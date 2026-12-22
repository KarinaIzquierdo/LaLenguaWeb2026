from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone
from api.models import CustomUser, Venta, Suscripcion, NotificacionEstudiante, NotificacionAdmin


class Command(BaseCommand):
    help = (
        'Revisa las fechas límite de pago de las ventas con abonos: '
        'recordatorio al estudiante una semana antes, recordatorio al estudiante '
        'y aviso a los admins un día antes, y paso a mora (plan suspendido) '
        'de las ventas vencidas con saldo. Ejecutar una vez al día.'
    )

    def handle(self, *args, **options):
        hoy = timezone.localdate()
        admins = CustomUser.objects.filter(role='admin', is_active=True)

        ventas = Venta.objects.filter(
            estado__in=['pendiente', 'parcial'],
            fecha_limite_pago__isnull=False,
        ).select_related('estudiante', 'plan')

        avisos_semana = 0
        avisos_dia = 0
        en_mora = 0

        for venta in ventas:
            nombre = venta.estudiante.get_full_name() or venta.estudiante.username
            saldo = venta.saldo_pendiente
            fecha_str = venta.fecha_limite_pago.strftime('%d/%m/%Y')
            datos = {
                'venta_id': venta.id,
                'plan_nombre': venta.plan.nombre,
                'saldo_pendiente': str(saldo),
                'fecha_limite_pago': str(venta.fecha_limite_pago),
            }
            enviados = venta.avisos_pago_enviados or []

            if venta.fecha_limite_pago < hoy:
                # Plazo vencido sin pago completo: mora y plan suspendido
                venta.estado = 'mora'
                venta.save(update_fields=['estado', 'updated_at'])
                Suscripcion.objects.filter(venta=venta).update(estado='suspendida')

                NotificacionEstudiante.objects.create(
                    estudiante=venta.estudiante,
                    tipo='recordatorio_pago',
                    mensaje=(
                        f'Tu plan {venta.plan.nombre} quedó en mora: venció el plazo de pago ({fecha_str}) '
                        f'con saldo de ${saldo:,.0f}. Tu acceso a clases está suspendido y se reactivará al registrar tu pago.'
                    ),
                    datos_adicionales={**datos, 'estado': 'mora'},
                )
                for admin in admins:
                    NotificacionAdmin.objects.create(
                        admin=admin,
                        tipo='venta_pendiente',
                        titulo=f'Venta en mora: {nombre}',
                        mensaje=f'Venta #{venta.id} de {nombre} ({venta.plan.nombre}) en mora. Saldo: ${saldo:,.0f}. Plan suspendido.',
                        prioridad='urgente',
                        datos_adicionales={**datos, 'estado': 'mora'},
                    )
                en_mora += 1

            elif venta.fecha_limite_pago == hoy + timedelta(days=1) and 'dia' not in enviados:
                # Un día antes: recordatorio al estudiante y aviso a los admins (sutil)
                NotificacionEstudiante.objects.create(
                    estudiante=venta.estudiante,
                    tipo='recordatorio_pago',
                    mensaje=f'Mañana vence tu plazo de pago del plan {venta.plan.nombre}. Saldo pendiente: ${saldo:,.0f}.',
                    datos_adicionales=datos,
                )
                for admin in admins:
                    NotificacionAdmin.objects.create(
                        admin=admin,
                        tipo='venta_pendiente',
                        titulo='Plazo de pago por vencer',
                        mensaje=f'Mañana vence el plazo de pago de {nombre} (venta #{venta.id}). Saldo: ${saldo:,.0f}.',
                        prioridad='media',
                        datos_adicionales=datos,
                    )
                venta.avisos_pago_enviados = enviados + ['dia']
                venta.save(update_fields=['avisos_pago_enviados', 'updated_at'])
                avisos_dia += 1

            elif venta.fecha_limite_pago == hoy + timedelta(days=7) and 'semana' not in enviados:
                # Una semana antes: recordatorio solo al estudiante (sutil)
                NotificacionEstudiante.objects.create(
                    estudiante=venta.estudiante,
                    tipo='recordatorio_pago',
                    mensaje=f'El {fecha_str} vence tu plazo de pago del plan {venta.plan.nombre}. Saldo pendiente: ${saldo:,.0f}.',
                    datos_adicionales=datos,
                )
                venta.avisos_pago_enviados = enviados + ['semana']
                venta.save(update_fields=['avisos_pago_enviados', 'updated_at'])
                avisos_semana += 1

        self.stdout.write(self.style.SUCCESS(
            f'Revisión de plazos completada: {avisos_semana} avisos de semana, '
            f'{avisos_dia} avisos de día previo, {en_mora} ventas pasadas a mora.'
        ))
