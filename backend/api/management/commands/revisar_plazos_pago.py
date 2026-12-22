from django.core.management.base import BaseCommand
from django.utils import timezone
from api.models import CustomUser, Venta, Suscripcion, NotificacionEstudiante, NotificacionAdmin


class Command(BaseCommand):
    help = (
        'Revisa las ventas con abonos y fecha límite de pago: '
        'notifica al estudiante y a los admins el día del vencimiento '
        'y pasa a mora (suspendiendo el plan) las ventas vencidas con saldo. '
        'Ejecutar una vez al día.'
    )

    def handle(self, *args, **options):
        hoy = timezone.localdate()
        admins = CustomUser.objects.filter(role='admin', is_active=True)

        ventas = Venta.objects.filter(
            estado__in=['pendiente', 'parcial'],
            fecha_limite_pago__isnull=False,
        ).select_related('estudiante', 'plan')

        notificadas = 0
        en_mora = 0

        for venta in ventas:
            nombre = venta.estudiante.get_full_name() or venta.estudiante.username
            saldo = venta.saldo_pendiente
            datos = {
                'venta_id': venta.id,
                'plan_nombre': venta.plan.nombre,
                'saldo_pendiente': str(saldo),
                'fecha_limite_pago': str(venta.fecha_limite_pago),
            }

            if venta.fecha_limite_pago < hoy:
                # Plazo vencido sin pago completo: pasa a mora y se suspende el plan
                venta.estado = 'mora'
                venta.save(update_fields=['estado', 'updated_at'])
                Suscripcion.objects.filter(venta=venta).update(estado='suspendida')

                NotificacionEstudiante.objects.create(
                    estudiante=venta.estudiante,
                    tipo='recordatorio_pago',
                    mensaje=(
                        f'Tu plan {venta.plan.nombre} quedó EN MORA porque venció el plazo de pago '
                        f'({venta.fecha_limite_pago.strftime("%d/%m/%Y")}) con un saldo de ${saldo:,.0f}. '
                        'Tu acceso a clases está suspendido y se reactivará cuando registres tu pago.'
                    ),
                    datos_adicionales={**datos, 'estado': 'mora'},
                )
                for admin in admins:
                    NotificacionAdmin.objects.create(
                        admin=admin,
                        tipo='venta_pendiente',
                        titulo=f'Venta en mora: {nombre}',
                        mensaje=(
                            f'La venta #{venta.id} de {nombre} ({venta.plan.nombre}) quedó en mora. '
                            f'Saldo pendiente: ${saldo:,.0f}. El plan fue suspendido.'
                        ),
                        prioridad='urgente',
                        datos_adicionales={**datos, 'estado': 'mora'},
                    )
                en_mora += 1

            elif venta.fecha_limite_pago == hoy and venta.recordatorio_limite_enviado != hoy:
                # Día del vencimiento: recordatorio al estudiante y aviso a los admins
                NotificacionEstudiante.objects.create(
                    estudiante=venta.estudiante,
                    tipo='recordatorio_pago',
                    mensaje=(
                        f'¡Hoy vence tu plazo de pago! Tu saldo pendiente del plan {venta.plan.nombre} '
                        f'es ${saldo:,.0f}. Realiza tu abono hoy para evitar quedar en mora y perder el acceso a clases.'
                    ),
                    datos_adicionales=datos,
                )
                for admin in admins:
                    NotificacionAdmin.objects.create(
                        admin=admin,
                        tipo='venta_pendiente',
                        titulo=f'Vence hoy el plazo de pago: {nombre}',
                        mensaje=(
                            f'Hoy vence el plazo de pago de la venta #{venta.id} de {nombre} '
                            f'({venta.plan.nombre}). Saldo pendiente: ${saldo:,.0f}.'
                        ),
                        prioridad='alta',
                        datos_adicionales=datos,
                    )
                venta.recordatorio_limite_enviado = hoy
                venta.save(update_fields=['recordatorio_limite_enviado', 'updated_at'])
                notificadas += 1

        self.stdout.write(self.style.SUCCESS(
            f'Revisión de plazos completada: {notificadas} ventas notificadas el día del vencimiento, '
            f'{en_mora} ventas pasadas a mora.'
        ))
