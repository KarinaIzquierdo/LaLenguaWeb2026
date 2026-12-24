import './ModalConfirmacion.css';

interface ModalConfirmacionProps {
  titulo: string;
  mensaje: string;
  detalle?: string;
  textoConfirmar?: string;
  textoCancelar?: string;
  cargando?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ModalConfirmacion({
  titulo,
  mensaje,
  detalle,
  textoConfirmar = 'Confirmar',
  textoCancelar = 'Cancelar',
  cargando = false,
  onConfirm,
  onClose,
}: ModalConfirmacionProps) {
  return (
    <div
      className="modal-overlay-confirmar"
      onClick={(e) => {
        e.stopPropagation();
        if (!cargando) onClose();
      }}
    >
      <div className="modal-confirmar" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-confirmar">
          <div className="confirmar-logo-marco">
            <img src="/logo-carga.jpeg" alt="La Lengua" className="confirmar-logo" />
          </div>
          <h2>{titulo}</h2>
          <button className="btn-close-confirmar" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>

        <div className="modal-body-confirmar">
          <p className="mensaje-confirmar">{mensaje}</p>
          {detalle && <div className="detalle-confirmar">{detalle}</div>}
          <div className="warning-box-confirmar">
            <strong>⚠️ Ten en cuenta:</strong> esta acción no se puede deshacer.
          </div>
        </div>

        <div className="modal-actions-confirmar">
          <button type="button" className="btn-cancelar-confirmar" onClick={onClose} disabled={cargando}>
            {textoCancelar}
          </button>
          <button type="button" className="btn-confirmar-confirmar" onClick={onConfirm} disabled={cargando}>
            {cargando ? 'Procesando...' : textoConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
