from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Venta, Abono, Suscripcion, NotificacionEstudiante
from .serializers import AbonoSerializer, VentaSerializer
from .subscription_views import add_months


def _clases_totales_plan(plan):
    """Misma regla usada al asignar planes manualmente."""
    if 'Cero a Héroe' in plan.nombre or 'Kids' in plan.nombre:
        return 8
    return 9


def activar_suscripcion_por_abono(venta):
    """Crea (o reactiva) la suscripción de la venta. Se llama desde el primer abono."""
    hoy = timezone.localdate()
    if not venta.fecha_inicio_plan:
        venta.fecha_inicio_plan = hoy
        venta.fecha_fin_plan = add_months(hoy, venta.plan.duracion_meses)

    suscripcion, creada = Suscripcion.objects.get_or_create(
        venta=venta,
        defaults={
            'estudiante': venta.estudiante,
            'plan': venta.plan,
            'fecha_inicio': venta.fecha_inicio_plan,
            'fecha_fin': venta.fecha_fin_plan,
            'estado': 'activa',
            'clases_totales': _clases_totales_plan(venta.plan),
            'clases_tomadas': 0,
        }
    )
    if not creada:
        suscripcion.estado = 'activa'
        suscripcion.save(update_fields=['estado', 'updated_at'])
        return suscripcion

    try:
        NotificacionEstudiante.objects.create(
            estudiante=venta.estudiante,
            tipo='plan_asignado',
            mensaje=f'¡Bienvenido! Se ha activado tu plan {venta.plan.nombre} con tu primer abono. '
                    f'Tienes {suscripcion.clases_totales} clases disponibles hasta el '
                    f'{suscripcion.fecha_fin.strftime("%d/%m/%Y")}',
            datos_adicionales={
                'venta_id': venta.id,
                'suscripcion_id': suscripcion.id,
                'plan_nombre': venta.plan.nombre,
                'fecha_inicio': str(suscripcion.fecha_inicio),
                'fecha_fin': str(suscripcion.fecha_fin),
                'clases_totales': suscripcion.clases_totales,
            }
        )
    except Exception:
        pass
    return suscripcion


def sincronizar_venta_tras_abonos(venta):
    """Recalcula el estado de la venta según sus abonos.

    - Sin abonos: pendiente y suscripción cancelada.
    - Con abonos: plan activo desde el primer abono; parcial si queda saldo,
      pagado si los abonos cubren el total (también reactiva una venta en mora).
    """
    if venta.estado in ('cancelado', 'reembolsado'):
        return

    total_abonado = venta.abonos.aggregate(total=Sum('monto'))['total'] or Decimal('0')

    if total_abonado <= 0:
        venta.estado = 'pendiente'
        venta.fecha_pago = None
        Suscripcion.objects.filter(venta=venta).update(estado='cancelada')
    else:
        activar_suscripcion_por_abono(venta)
        if total_abonado >= venta.precio_total:
            venta.estado = 'pagado'
            venta.fecha_limite_pago = None
            venta.recordatorio_limite_enviado = None
            if not venta.fecha_pago:
                venta.fecha_pago = timezone.now()
        else:
            venta.estado = 'parcial'

    venta.save()


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def abonos_list_create_view(request, venta_id):
    """
    GET: historial de abonos de una venta con su resumen de pago.
    POST: registrar un abono. Activa el plan desde el primer abono y guarda
    la fecha límite del próximo pago cuando la venta queda con saldo.
    """
    venta = get_object_or_404(Venta, pk=venta_id)

    if request.method == 'GET':
        serializer = AbonoSerializer(venta.abonos.all(), many=True)
        return Response({
            'success': True,
            'data': {
                'abonos': serializer.data,
                'monto_abonado': float(venta.monto_abonado),
                'saldo_pendiente': float(venta.saldo_pendiente),
                'precio_total': float(venta.precio_total),
                'estado': venta.estado,
                'fecha_limite_pago': venta.fecha_limite_pago,
            }
        }, status=status.HTTP_200_OK)

    # POST: registrar abono
    if venta.estado in ('cancelado', 'reembolsado'):
        return Response({
            'success': False,
            'message': f'No se pueden registrar abonos en una venta {venta.estado}'
        }, status=status.HTTP_400_BAD_REQUEST)

    try:
        monto = Decimal(str(request.data.get('monto', '0')))
    except Exception:
        return Response({'success': False, 'message': 'El monto del abono no es válido'},
                        status=status.HTTP_400_BAD_REQUEST)

    if monto <= 0:
        return Response({'success': False, 'message': 'El monto del abono debe ser mayor a cero'},
                        status=status.HTTP_400_BAD_REQUEST)

    metodo_pago = request.data.get('metodo_pago') or venta.metodo_pago
    if metodo_pago not in dict(Venta.METODO_PAGO_CHOICES):
        return Response({'success': False, 'message': 'Método de pago no válido'},
                        status=status.HTTP_400_BAD_REQUEST)

    fecha_limite_str = request.data.get('fecha_limite_pago')
    fecha_limite = None
    if fecha_limite_str:
        try:
            fecha_limite = date.fromisoformat(str(fecha_limite_str))
        except ValueError:
            return Response({'success': False, 'message': 'La fecha límite debe tener formato AAAA-MM-DD'},
                            status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        venta = Venta.objects.select_for_update().get(pk=venta_id)
        saldo = venta.saldo_pendiente
        # Se permite abonar siempre que haya saldo, incluso en ventas marcadas
        # 'pagado' por asignaciones manuales de plan (pagos no registrados)
        if saldo <= 0:
            return Response({'success': False, 'message': 'Esta venta ya está pagada en su totalidad'},
                            status=status.HTTP_400_BAD_REQUEST)
        if monto > saldo:
            return Response({
                'success': False,
                'message': f'El abono supera el saldo pendiente (${saldo})'
            }, status=status.HTTP_400_BAD_REQUEST)

        queda_con_saldo = monto < saldo
        if queda_con_saldo and not fecha_limite:
            return Response({
                'success': False,
                'message': 'Debes indicar la fecha límite del próximo pago (fecha_limite_pago)'
            }, status=status.HTTP_400_BAD_REQUEST)

        abono = Abono.objects.create(
            venta=venta,
            monto=monto,
            metodo_pago=metodo_pago,
            referencia_pago=request.data.get('referencia_pago', ''),
            notas=request.data.get('notas', ''),
            registrado_por=request.user if request.user.is_authenticated else None,
        )

        if queda_con_saldo:
            venta.fecha_limite_pago = fecha_limite
            venta.recordatorio_limite_enviado = None
        sincronizar_venta_tras_abonos(venta)

    if venta.estado == 'pagado':
        mensaje = 'Abono registrado. Plan pagado en su totalidad'
    else:
        mensaje = 'Abono registrado. Plan activo; próxima fecha límite de pago guardada'
    return Response({
        'success': True,
        'data': {
            'abono': AbonoSerializer(abono).data,
            'venta': VentaSerializer(venta).data,
        },
        'message': mensaje
    }, status=status.HTTP_201_CREATED)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def abono_delete_view(request, pk):
    """Anular un abono (solo administradores). Recalcula el estado de la venta."""
    if not (request.user.is_superuser or request.user.is_staff or getattr(request.user, 'role', '') == 'admin'):
        return Response({'success': False, 'message': 'Solo los administradores pueden anular abonos'},
                        status=status.HTTP_403_FORBIDDEN)

    abono = get_object_or_404(Abono, pk=pk)
    with transaction.atomic():
        venta = Venta.objects.select_for_update().get(pk=abono.venta_id)
        abono.delete()
        sincronizar_venta_tras_abonos(venta)

    return Response({
        'success': True,
        'data': VentaSerializer(venta).data,
        'message': 'Abono anulado exitosamente'
    }, status=status.HTTP_200_OK)
