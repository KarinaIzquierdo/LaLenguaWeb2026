import React, { useEffect, useMemo, useState } from 'react';
import { financialService, type AbonosResumen, type Venta } from '../../services/financialService';
import ModalConfirmacion from './ModalConfirmacion';
import './AbonoModal.css';

interface AbonoModalProps {
  venta: Venta;
  onClose: () => void;
  onVentaActualizada: (venta: Venta) => void;
}

const METODOS_PAGO = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'otro', label: 'Otro' },
];

const formatearPrecio = (valor: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP' }).format(valor || 0);

// Formato colombiano: puntos como separadores de miles, sin decimales
const soloDigitos = (texto: string) => texto.replace(/[^\d]/g, '');
const formatearMiles = (digitos: string) => digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const parsearMonto = (texto: string) => Number(soloDigitos(texto)) || 0;

const fechaPorDefecto = () => {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().split('T')[0];
};

const AbonoModal: React.FC<AbonoModalProps> = ({ venta, onClose, onVentaActualizada }) => {
  const [resumen, setResumen] = useState<AbonosResumen | null>(null);
  const [monto, setMonto] = useState<string>(formatearMiles(String(Math.round(venta.saldo_pendiente))));
  const [metodoPago, setMetodoPago] = useState('efectivo');
  const [notas, setNotas] = useState('');
  const [fechaLimite, setFechaLimite] = useState(fechaPorDefecto());
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [anulandoId, setAnulandoId] = useState<number | null>(null);
  const [confirmandoAnular, setConfirmandoAnular] = useState<number | null>(null);

  useEffect(() => {
    cargarHistorial();
  }, [venta.id]);

  const cargarHistorial = async () => {
    try {
      const data = await financialService.getAbonos(venta.id);
      setResumen(data);
    } catch (e) {
      console.error(e);
      setError('No se pudo cargar el historial de abonos');
    }
  };

  const saldoActual = resumen ? resumen.saldo_pendiente : venta.saldo_pendiente;
  const abonadoActual = resumen ? resumen.monto_abonado : venta.monto_abonado;
  const totalActual = resumen ? resumen.precio_total : venta.precio_total;
  const montoNumero = parsearMonto(monto);
  const completaPago = montoNumero >= saldoActual && saldoActual > 0;
  const progreso = useMemo(
    () => (totalActual > 0 ? Math.min(100, Math.round((abonadoActual / totalActual) * 100)) : 0),
    [abonadoActual, totalActual]
  );

  const registrarAbono = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExito(null);
    if (montoNumero <= 0) {
      setError('El valor del abono debe ser mayor a cero');
      return;
    }
    if (montoNumero > saldoActual) {
      setError(`El abono supera el saldo pendiente (${formatearPrecio(saldoActual)})`);
      return;
    }
    if (!completaPago && !fechaLimite) {
      setError('Indica la fecha límite del próximo pago');
      return;
    }

    setCargando(true);
    try {
      const { venta: ventaActualizada } = await financialService.createAbono(venta.id, {
        monto: montoNumero,
        metodo_pago: metodoPago,
        notas,
        ...(completaPago ? {} : { fecha_limite_pago: fechaLimite }),
      });
      onVentaActualizada(ventaActualizada);
      await cargarHistorial();
      setMonto(formatearMiles(String(Math.round(ventaActualizada.saldo_pendiente))));
      setNotas('');
      setExito(
        ventaActualizada.estado === 'pagado'
          ? `✅ Abono realizado: ${formatearPrecio(montoNumero)} registrado correctamente. La venta quedó PAGADA en su totalidad.`
          : `✅ Abono realizado: ${formatearPrecio(montoNumero)} registrado correctamente. Nuevo saldo pendiente: ${formatearPrecio(ventaActualizada.saldo_pendiente)}.`
      );
    } catch (e: any) {
      setError(e.message || 'Ocurrió un error al registrar el abono');
    } finally {
      setCargando(false);
    }
  };

  const anularAbono = async () => {
    if (confirmandoAnular === null) return;
    const id = confirmandoAnular;
    setAnulandoId(id);
    setError(null);
    try {
      const ventaActualizada = await financialService.deleteAbono(id);
      onVentaActualizada(ventaActualizada);
      await cargarHistorial();
      setMonto(formatearMiles(String(Math.round(ventaActualizada.saldo_pendiente))));
      setConfirmandoAnular(null);
    } catch (e: any) {
      setError(e.message || 'No se pudo anular el abono');
    } finally {
      setAnulandoId(null);
    }
  };

  return (
    <div className="abono-modal-overlay" onClick={onClose}>
      <div className="abono-modal" onClick={(e) => e.stopPropagation()}>
        <div className="abono-modal-header">
          <h3>Abonos — Venta #{venta.id}</h3>
          <button className="abono-modal-close" onClick={onClose}>✕</button>
        </div>

        <div className="abono-modal-body">
          <div className="abono-resumen">
            <p><strong>Estudiante:</strong> {venta.estudiante_nombre}</p>
            <p><strong>Plan:</strong> {venta.plan_nombre}</p>
            <div className="abono-resumen-montos">
              <span>Total: <strong>{formatearPrecio(totalActual)}</strong></span>
              <span>Abonado: <strong>{formatearPrecio(abonadoActual)}</strong></span>
              <span>Saldo: <strong className="abono-saldo">{formatearPrecio(saldoActual)}</strong></span>
            </div>
            <div className="abono-progreso">
              <div className="abono-progreso-barra" style={{ width: `${progreso}%` }} />
            </div>
            <p className="abono-progreso-texto">{progreso}% pagado</p>
            {venta.fecha_limite_pago && (
              <p className="abono-fecha-limite">
                📅 Fecha límite del próximo pago: <strong>{venta.fecha_limite_pago}</strong>
              </p>
            )}
          </div>

          {exito && <div className="abono-exito">{exito}</div>}
          {error && <div className="abono-error">❌ Abono rechazado: {error}</div>}

          {saldoActual > 0 && (
            <form className="abono-form" onSubmit={registrarAbono}>
              <h4>Registrar abono</h4>
              <div className="abono-form-grid">
                <label>
                  Valor del abono *
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ej: 50.000"
                    value={monto}
                    onChange={(e) => setMonto(formatearMiles(soloDigitos(e.target.value)))}
                    required
                  />
                </label>
                <label>
                  Método de pago *
                  <select value={metodoPago} onChange={(e) => setMetodoPago(e.target.value)}>
                    {METODOS_PAGO.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  📅 Fecha límite del próximo pago {!completaPago && '*'}
                  <input
                    type="date"
                    value={fechaLimite}
                    onChange={(e) => setFechaLimite(e.target.value)}
                    required={!completaPago}
                  />
                </label>
              </div>
              <label className="abono-notas">
                Notas (opcional)
                <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={2} />
              </label>
              <p className="abono-ayuda">
                {completaPago
                  ? '✅ Con este abono la venta queda PAGADA en su totalidad.'
                  : '✅ El plan queda/se mantiene ACTIVO desde el primer abono. En la fecha límite se notificará al estudiante y al admin; si vence sin pago, la venta pasa a mora.'}
              </p>
              <button type="submit" className="abono-btn-registrar" disabled={cargando}>
                {cargando ? 'Registrando...' : 'Registrar abono'}
              </button>
            </form>
          )}

          <div className="abono-historial">
            <h4>Historial de abonos</h4>
            {!resumen ? (
              <p>Cargando historial...</p>
            ) : resumen.abonos.length === 0 ? (
              <p className="abono-vacio">Aún no hay abonos registrados en esta venta.</p>
            ) : (
              <ul>
                {resumen.abonos.map((a) => (
                  <li key={a.id} className="abono-item">
                    <div>
                      <strong>{formatearPrecio(Number(a.monto))}</strong>
                      <span className="abono-item-detalle">
                        {new Date(a.fecha).toLocaleDateString('es-CO')} · {a.metodo_pago}
                        {a.referencia_pago ? ` · Ref: ${a.referencia_pago}` : ''}
                        {a.registrado_por_nombre ? ` · ${a.registrado_por_nombre}` : ''}
                      </span>
                    </div>
                    <button
                      className="abono-btn-anular"
                      onClick={() => setConfirmandoAnular(a.id)}
                      disabled={anulandoId === a.id}
                      title="Anular abono (solo administradores)"
                    >
                      {anulandoId === a.id ? '...' : 'Anular'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {confirmandoAnular !== null && resumen && (() => {
        const abono = resumen.abonos.find((x) => x.id === confirmandoAnular);
        return (
          <ModalConfirmacion
            titulo="Anular abono"
            mensaje="¿Seguro que deseas anular este abono? El estado de la venta y el saldo se recalcularán automáticamente."
            detalle={
              abono
                ? `${formatearPrecio(Number(abono.monto))} · ${new Date(abono.fecha).toLocaleDateString('es-CO')} · ${abono.metodo_pago}`
                : undefined
            }
            textoConfirmar="Sí, anular abono"
            cargando={anulandoId !== null}
            onConfirm={anularAbono}
            onClose={() => { if (anulandoId === null) setConfirmandoAnular(null); }}
          />
        );
      })()}
    </div>
  );
};

export default AbonoModal;
