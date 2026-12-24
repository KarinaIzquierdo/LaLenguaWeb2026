from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Material, Clase, NIVELES_INGLES
from .serializers import MaterialSerializer

MAX_PDF_BYTES = 50 * 1024 * 1024  # 50 MB

NIVELES_VALIDOS = [codigo for codigo, _ in NIVELES_INGLES]


def _es_profesor_o_admin(user):
    return user.role in ('profesor', 'admin', 'financiero')


def _puede_gestionar(user, material):
    """Solo el profesor que subió el material o el admin pueden editarlo/eliminarlo."""
    return user.role == 'admin' or material.subido_por_id == user.id


def _queryset_para_usuario(user):
    """Visibilidad según rol: estudiantes solo su nivel y activos; staff ve todo."""
    if user.role == 'student':
        qs = Material.objects.filter(activo=True)
        if user.english_level:
            qs = qs.filter(nivel=user.english_level)
        else:
            qs = qs.none()
        return qs
    return Material.objects.all()


def _validar_payload(request, archivo, es_edicion=False):
    """Valida tipo/nivel/recurso y reglas de archivo/URL. Retorna (errores, datos)."""
    errores = {}
    data = request.data

    tipo = data.get('tipo')
    if not es_edicion or tipo is not None:
        if tipo not in ('cartilla', 'grabacion'):
            errores['tipo'] = 'El tipo debe ser cartilla o grabacion'

    nivel = data.get('nivel')
    if not es_edicion or nivel is not None:
        if nivel not in NIVELES_VALIDOS:
            errores['nivel'] = 'Nivel inválido. Debe ser uno de: ' + ', '.join(NIVELES_VALIDOS)

    clase_id = data.get('clase')
    if clase_id:
        if not Clase.objects.filter(id=clase_id).exists():
            errores['clase'] = 'La clase indicada no existe'

    recurso_tipo = data.get('recurso_tipo')
    url = (data.get('url') or '').strip()

    if not es_edicion:
        # Reglas de creación: definir el recurso completo
        if tipo == 'grabacion' and not url:
            errores['url'] = 'Las grabaciones se comparten solo por enlace externo (Drive, YouTube, Meet...)'
        if tipo == 'grabacion' and archivo:
            errores['archivo'] = 'Las grabaciones no se suben como archivo; usa un enlace externo'
        if tipo == 'cartilla':
            if archivo and url:
                errores['recurso'] = 'Elige una sola opción: sube el PDF o pega el enlace, no ambos'
            if not archivo and not url:
                errores['recurso'] = 'Debes subir un archivo PDF o pegar un enlace externo'

    if archivo:
        nombre = (archivo.name or '').lower()
        if not nombre.endswith('.pdf'):
            errores['archivo'] = 'Solo se permiten archivos PDF'
        elif archivo.size > MAX_PDF_BYTES:
            errores['archivo'] = 'El PDF supera el tamaño máximo de 50 MB'

    if url and not url.startswith(('http://', 'https://')):
        errores['url'] = 'El enlace debe comenzar con http:// o https://'

    return errores


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def materiales_list_create_view(request):
    """
    GET: lista materiales según el rol del usuario.
      Filtros opcionales: ?nivel=A1&tipo=cartilla&clase=12&activo=1
    POST: crea un material (solo profesor/admin). Multipart si lleva PDF.
    """
    if request.method == 'GET':
        qs = _queryset_para_usuario(request.user).select_related('clase', 'subido_por')

        nivel = request.GET.get('nivel')
        if nivel:
            qs = qs.filter(nivel=nivel)
        tipo = request.GET.get('tipo')
        if tipo:
            qs = qs.filter(tipo=tipo)
        clase_id = request.GET.get('clase')
        if clase_id:
            qs = qs.filter(clase_id=clase_id)
        generales = request.GET.get('generales')
        if generales in ('1', 'true'):
            qs = qs.filter(clase__isnull=True)
        activo = request.GET.get('activo')
        if activo in ('1', 'true') and request.user.role != 'student':
            qs = qs.filter(activo=True)
        elif activo in ('0', 'false') and request.user.role != 'student':
            qs = qs.filter(activo=False)

        serializer = MaterialSerializer(qs, many=True, context={'request': request})
        return Response({'materiales': serializer.data, 'total': qs.count()})

    # POST
    if not _es_profesor_o_admin(request.user):
        return Response({'error': 'Solo los profesores o administradores pueden subir materiales'},
                        status=status.HTTP_403_FORBIDDEN)

    archivo = request.FILES.get('archivo')
    errores = _validar_payload(request, archivo)
    if errores:
        return Response({'errores': errores}, status=status.HTTP_400_BAD_REQUEST)

    data = request.data
    url = (data.get('url') or '').strip() or None
    material = Material(
        titulo=data.get('titulo', '').strip(),
        descripcion=data.get('descripcion', '').strip() or None,
        tipo=data.get('tipo'),
        nivel=data.get('nivel'),
        clase_id=data.get('clase') or None,
        recurso_tipo='pdf' if archivo else 'url',
        archivo=archivo,
        url=url,
        subido_por=request.user,
    )
    if not material.titulo:
        return Response({'errores': {'titulo': 'El título es obligatorio'}}, status=status.HTTP_400_BAD_REQUEST)
    material.save()

    serializer = MaterialSerializer(material, context={'request': request})
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def material_detail_view(request, pk):
    """
    GET: detalle de un material (respetando visibilidad por rol).
    PATCH: edita título/descripcion/nivel/clase/activo/url o reemplaza el PDF.
    DELETE: elimina el material y su archivo físico.
    Edición/eliminación: solo el profesor que lo subió o el admin.
    """
    qs = _queryset_para_usuario(request.user)
    material = get_object_or_404(Material, pk=pk)
    if request.user.role == 'student' and not qs.filter(pk=pk).exists():
        return Response({'error': 'No tienes acceso a este material'}, status=status.HTTP_403_FORBIDDEN)

    if request.method == 'GET':
        return Response(MaterialSerializer(material, context={'request': request}).data)

    if not _puede_gestionar(request.user, material):
        return Response({'error': 'Solo quien subió el material o el administrador puede modificarlo'},
                        status=status.HTTP_403_FORBIDDEN)

    if request.method == 'DELETE':
        if material.archivo:
            material.archivo.delete(save=False)
        material.delete()
        return Response({'mensaje': 'Material eliminado correctamente'})

    # PATCH
    archivo = request.FILES.get('archivo')
    errores = _validar_payload(request, archivo, es_edicion=True)
    if errores:
        return Response({'errores': errores}, status=status.HTTP_400_BAD_REQUEST)

    data = request.data
    if 'titulo' in data:
        titulo = data.get('titulo', '').strip()
        if not titulo:
            return Response({'errores': {'titulo': 'El título no puede quedar vacío'}},
                            status=status.HTTP_400_BAD_REQUEST)
        material.titulo = titulo
    if 'descripcion' in data:
        material.descripcion = data.get('descripcion', '').strip() or None
    if 'nivel' in data:
        material.nivel = data['nivel']
    if 'clase' in data:
        material.clase_id = data.get('clase') or None
    if 'activo' in data:
        material.activo = str(data.get('activo')).lower() in ('1', 'true', 'si')
    if 'url' in data:
        url = (data.get('url') or '').strip() or None
        material.url = url
        if url:
            if material.archivo:
                material.archivo.delete(save=False)
            material.archivo = None
            material.recurso_tipo = 'url'
    if archivo:
        if material.archivo:
            material.archivo.delete(save=False)
        material.archivo = archivo
        material.url = None
        material.recurso_tipo = 'pdf'

    material.save()
    return Response(MaterialSerializer(material, context={'request': request}).data)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def niveles_list_view(request):
    """Lista los niveles válidos de la plataforma para los selectores del frontend."""
    return Response({'niveles': [{'codigo': c, 'nombre': n} for c, n in NIVELES_INGLES]})
