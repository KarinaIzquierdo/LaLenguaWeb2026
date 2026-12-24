import { useEffect, useMemo, useState } from 'react';
import './MaterialesProfesor.css';
import { materialService, type Material, type NuevoMaterial } from '../../services/materialService';
import { ClaseService } from '../../services/claseService';
import ModalConfirmacion from '../DashboardAdmin/ModalConfirmacion';

const NIVELES = ['A1', 'A1+', 'A2', 'A2+', 'B1', 'B1+', 'B2', 'B2+', 'C1', 'C1+', 'C2'];

interface ClaseOpcion {
  id: number;
  nombre: string;
  fecha?: string;
  nivel?: string;
}

export default function MaterialesProfesor() {
  const [materiales, setMateriales] = useState<Material[]>([]);
  const [clases, setClases] = useState<ClaseOpcion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  // Filtros
  const [filtroNivel, setFiltroNivel] = useState('');
  const [filtroTipo, setFiltroTipo] = useState('');

  // Formulario de subida
  const [mostrarForm, setMostrarForm] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [tipo, setTipo] = useState<'cartilla' | 'grabacion'>('cartilla');
  const [nivel, setNivel] = useState('A1');
  const [claseId, setClaseId] = useState<number | null>(null);
  const [modoCartilla, setModoCartilla] = useState<'pdf' | 'url'>('pdf');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [subiendo, setSubiendo] = useState(false);

  // Edición y eliminación
  const [editando, setEditando] = useState<Material | null>(null);
  const [editTitulo, setEditTitulo] = useState('');
  const [editDescripcion, setEditDescripcion] = useState('');
  const [editNivel, setEditNivel] = useState('A1');
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<Material | null>(null);
  const [eliminando, setEliminando] = useState(false);

  const cargar = async () => {
    try {
      const data = await materialService.getMateriales();
      setMateriales(data);
    } catch (e: any) {
      setError(e.message || 'No se pudieron cargar los materiales');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargar();
    ClaseService.getClases()
      .then((lista: any[]) => setClases(lista.map((c: any) => ({ id: c.id, nombre: c.nombre || c.tema, fecha: c.fecha, nivel: c.nivel }))))
      .catch(() => {});
  }, []);

  const materialesFiltrados = useMemo(
    () =>
      materiales.filter(
        (m) => (!filtroNivel || m.nivel === filtroNivel) && (!filtroTipo || m.tipo === filtroTipo)
      ),
    [materiales, filtroNivel, filtroTipo]
  );

  const aviso = (msg: string) => {
    setExito(msg);
    setError(null);
    setTimeout(() => setExito(null), 5000);
  };

  const fallo = (msg: string) => {
    setError(msg);
    setExito(null);
  };

  const limpiarForm = () => {
    setTitulo('');
    setDescripcion('');
    setTipo('cartilla');
    setNivel('A1');
    setClaseId(null);
    setModoCartilla('pdf');
    setArchivo(null);
    setUrl('');
  };

  const subir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) return fallo('El título es obligatorio');
    const esUrl = tipo === 'grabacion' || modoCartilla === 'url';
    if (esUrl && !url.trim()) return fallo(tipo === 'grabacion' ? 'Pega el enlace de la grabación' : 'Pega el enlace de la cartilla');
    if (!esUrl && !archivo) return fallo('Selecciona el archivo PDF');

    setSubiendo(true);
    setError(null);
    try {
      const datos: NuevoMaterial = {
        titulo: titulo.trim(),
        descripcion: descripcion.trim() || undefined,
        tipo,
        nivel,
        clase: claseId,
        ...(esUrl ? { url: url.trim() } : { archivo }),
      };
      await materialService.crearMaterial(datos);
      await cargar();
      limpiarForm();
      setMostrarForm(false);
      aviso(`Material "${datos.titulo}" publicado correctamente para el nivel ${nivel}.`);
    } catch (err: any) {
      fallo(err.message);
    } finally {
      setSubiendo(false);
    }
  };

  const abrirEdicion = (m: Material) => {
    setEditando(m);
    setEditTitulo(m.titulo);
    setEditDescripcion(m.descripcion || '');
    setEditNivel(m.nivel);
  };

  const guardarEdicion = async () => {
    if (!editando) return;
    setGuardandoEdicion(true);
    try {
      await materialService.editarMaterial(editando.id, {
        titulo: editTitulo.trim(),
        descripcion: editDescripcion.trim(),
        nivel: editNivel,
      });
      await cargar();
      setEditando(null);
      aviso('Material actualizado correctamente.');
    } catch (err: any) {
      fallo(err.message);
    } finally {
      setGuardandoEdicion(false);
    }
  };

  const alternarActivo = async (m: Material) => {
    try {
      await materialService.editarMaterial(m.id, { activo: !m.activo });
      await cargar();
      aviso(m.activo ? 'Material retirado: los estudiantes ya no lo ven.' : 'Material visible de nuevo para los estudiantes.');
    } catch (err: any) {
      fallo(err.message);
    }
  };

  const eliminar = async () => {
    if (!confirmandoEliminar) return;
    setEliminando(true);
    try {
      await materialService.eliminarMaterial(confirmandoEliminar.id);
      await cargar();
      setConfirmandoEliminar(null);
      aviso('Material eliminado correctamente.');
    } catch (err: any) {
      fallo(err.message);
    } finally {
      setEliminando(false);
    }
  };

  const clasesDelNivel = useMemo(
    () => clases.filter((c) => !c.nivel || c.nivel === nivel),
    [clases, nivel]
  );

  return (
    <div className="matp">
      <div className="matp-header">
        <div>
          <h2>Biblioteca de materiales</h2>
          <p className="matp-sub">Cartillas y grabaciones organizadas por nivel. Los estudiantes solo ven las de su nivel.</p>
        </div>
        <button className="matp-btn-subir" onClick={() => setMostrarForm(!mostrarForm)}>
          {mostrarForm ? 'Cerrar formulario' : 'Subir material'}
        </button>
      </div>

      {exito && <div className="matp-exito">{exito}</div>}
      {error && <div className="matp-error">{error}</div>}

      {mostrarForm && (
        <form className="matp-form" onSubmit={subir}>
          <h3>Nuevo material</h3>
          <div className="matp-form-grid">
            <label className="matp-col-2">
              Título *
              <input type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ej: Grabación clase 12 - Present Perfect" required />
            </label>
            <label>
              Tipo *
              <select value={tipo} onChange={(e) => setTipo(e.target.value as 'cartilla' | 'grabacion')}>
                <option value="cartilla">Cartilla</option>
                <option value="grabacion">Grabación de clase</option>
              </select>
            </label>
            <label>
              Nivel *
              <select value={nivel} onChange={(e) => { setNivel(e.target.value); setClaseId(null); }}>
                {NIVELES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="matp-col-2">
              Clase específica (opcional — vacío = material general del nivel)
              <select value={claseId ?? ''} onChange={(e) => setClaseId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">General del nivel {nivel}</option>
                {clasesDelNivel.map((c) => (
                  <option key={c.id} value={c.id}>{c.nombre}{c.fecha ? ` — ${c.fecha}` : ''}</option>
                ))}
              </select>
            </label>
          </div>

          {tipo === 'cartilla' && (
            <div className="matp-modo">
              <span>¿Cómo la compartes?</span>
              <button type="button" className={modoCartilla === 'pdf' ? 'activo' : ''} onClick={() => setModoCartilla('pdf')}>Subir PDF</button>
              <button type="button" className={modoCartilla === 'url' ? 'activo' : ''} onClick={() => setModoCartilla('url')}>Pegar enlace</button>
            </div>
          )}

          {tipo === 'grabacion' || modoCartilla === 'url' ? (
            <label className="matp-full">
              Enlace {tipo === 'grabacion' ? 'de la grabación (Drive, YouTube, Meet...)' : 'externo'} *
              <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." required />
            </label>
          ) : (
            <label className="matp-full matp-archivo">
              Archivo PDF * (máximo 50 MB)
              <input type="file" accept="application/pdf,.pdf" onChange={(e) => setArchivo(e.target.files?.[0] || null)} required />
              {archivo && <span className="matp-archivo-nombre">{archivo.name} — {(archivo.size / 1024 / 1024).toFixed(1)} MB</span>}
            </label>
          )}

          <label className="matp-full">
            Descripción (opcional)
            <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={2} placeholder="Breve descripción del contenido..." />
          </label>

          <div className="matp-form-acciones">
            <button type="button" className="matp-btn-cancelar" onClick={() => { limpiarForm(); setMostrarForm(false); }}>Cancelar</button>
            <button type="submit" className="matp-btn-publicar" disabled={subiendo}>
              {subiendo ? 'Publicando...' : 'Publicar material'}
            </button>
          </div>
        </form>
      )}

      <div className="matp-filtros">
        <select value={filtroNivel} onChange={(e) => setFiltroNivel(e.target.value)}>
          <option value="">Todos los niveles</option>
          {NIVELES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
          <option value="">Cartillas y grabaciones</option>
          <option value="cartilla">Solo cartillas</option>
          <option value="grabacion">Solo grabaciones</option>
        </select>
        <span className="matp-conteo">{materialesFiltrados.length} material{materialesFiltrados.length !== 1 ? 'es' : ''}</span>
      </div>

      {cargando ? (
        <p className="matp-vacio">Cargando materiales...</p>
      ) : materialesFiltrados.length === 0 ? (
        <p className="matp-vacio">Aún no hay materiales{filtroNivel || filtroTipo ? ' con estos filtros' : ''}. Usa el botón "Subir material" para empezar.</p>
      ) : (
        <div className="matp-lista">
          {materialesFiltrados.map((m) => (
            <div key={m.id} className={`matp-card ${m.activo ? '' : 'inactivo'}`}>
              <div className="matp-card-info">
                <div className="matp-card-titulo">
                  <span className={`matp-badge ${m.tipo}`}>{m.tipo === 'cartilla' ? 'Cartilla' : 'Grabación'}</span>
                  <span className="matp-badge nivel">{m.nivel}</span>
                  {!m.activo && <span className="matp-badge retirado">Retirado</span>}
                  <h4>{m.titulo}</h4>
                </div>
                {m.descripcion && <p className="matp-card-desc">{m.descripcion}</p>}
                <p className="matp-card-meta">
                  {m.clase_nombre ? `Clase: ${m.clase_nombre}${m.clase_fecha ? ` — ${m.clase_fecha}` : ''}` : `General del nivel ${m.nivel}`}
                  {' · '}{new Date(m.created_at).toLocaleDateString('es-CO')}
                  {m.subido_por_nombre ? ` · ${m.subido_por_nombre}` : ''}
                </p>
              </div>
              <div className="matp-card-acciones">
                <a
                  className="matp-btn-ver"
                  href={m.recurso_tipo === 'pdf' ? (m.archivo_url || '#') : (m.url || '#')}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {m.recurso_tipo === 'pdf' ? 'Ver PDF' : 'Abrir enlace'}
                </a>
                <button className="matp-btn-editar" onClick={() => abrirEdicion(m)}>Editar</button>
                <button className="matp-btn-retirar" onClick={() => alternarActivo(m)}>
                  {m.activo ? 'Retirar' : 'Republicar'}
                </button>
                <button className="matp-btn-eliminar" onClick={() => setConfirmandoEliminar(m)}>Eliminar</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editando && (
        <div className="matp-modal-overlay" onClick={() => setEditando(null)}>
          <div className="matp-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Editar material</h3>
            <label>
              Título *
              <input type="text" value={editTitulo} onChange={(e) => setEditTitulo(e.target.value)} />
            </label>
            <label>
              Nivel
              <select value={editNivel} onChange={(e) => setEditNivel(e.target.value)}>
                {NIVELES.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>
              Descripción
              <textarea value={editDescripcion} onChange={(e) => setEditDescripcion(e.target.value)} rows={3} />
            </label>
            <div className="matp-form-acciones">
              <button className="matp-btn-cancelar" onClick={() => setEditando(null)}>Cancelar</button>
              <button className="matp-btn-publicar" onClick={guardarEdicion} disabled={guardandoEdicion || !editTitulo.trim()}>
                {guardandoEdicion ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmandoEliminar && (
        <ModalConfirmacion
          titulo="Eliminar material"
          mensaje="¿Seguro que deseas eliminar este material? Los estudiantes perderán acceso a él inmediatamente."
          detalle={`${confirmandoEliminar.titulo} · ${confirmandoEliminar.tipo === 'cartilla' ? 'Cartilla' : 'Grabación'} · Nivel ${confirmandoEliminar.nivel}`}
          textoConfirmar="Sí, eliminar"
          cargando={eliminando}
          onConfirm={eliminar}
          onClose={() => { if (!eliminando) setConfirmandoEliminar(null); }}
        />
      )}
    </div>
  );
}
