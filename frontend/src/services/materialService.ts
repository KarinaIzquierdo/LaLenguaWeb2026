// Servicio para materiales de apoyo: cartillas (PDF o enlace) y grabaciones (enlace)
import axios from 'axios';
import { API_BASE_URL } from '../config/api';

const API_URL = API_BASE_URL;

function getAuthHeaders() {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface Material {
  id: number;
  titulo: string;
  descripcion: string | null;
  tipo: 'cartilla' | 'grabacion';
  tipo_display: string;
  nivel: string;
  clase: number | null;
  clase_nombre: string | null;
  clase_fecha: string | null;
  recurso_tipo: 'pdf' | 'url';
  archivo: string | null;
  archivo_url: string | null;
  url: string | null;
  subido_por: number | null;
  subido_por_nombre: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

export interface MaterialesFiltro {
  nivel?: string;
  tipo?: string;
  clase?: number;
  generales?: boolean;
  activo?: boolean;
}

export interface NuevoMaterial {
  titulo: string;
  descripcion?: string;
  tipo: 'cartilla' | 'grabacion';
  nivel: string;
  clase?: number | null;
  url?: string;
  archivo?: File | null;
}

const extraerError = (e: any): string => {
  const errores = e?.response?.data?.errores;
  if (errores && typeof errores === 'object') {
    return Object.values(errores).join(' · ');
  }
  return e?.response?.data?.error || e?.message || 'Error de conexión';
};

export const materialService = {
  getMateriales: async (filtros: MaterialesFiltro = {}): Promise<Material[]> => {
    const params = new URLSearchParams();
    if (filtros.nivel) params.append('nivel', filtros.nivel);
    if (filtros.tipo) params.append('tipo', filtros.tipo);
    if (filtros.clase) params.append('clase', String(filtros.clase));
    if (filtros.generales) params.append('generales', '1');
    if (filtros.activo !== undefined) params.append('activo', filtros.activo ? '1' : '0');
    const qs = params.toString();
    const res = await axios.get(`${API_URL}/materiales/${qs ? `?${qs}` : ''}`, { headers: getAuthHeaders() });
    return res.data?.materiales ?? [];
  },

  getNiveles: async (): Promise<{ codigo: string; nombre: string }[]> => {
    const res = await axios.get(`${API_URL}/materiales/niveles/`, { headers: getAuthHeaders() });
    return res.data?.niveles ?? [];
  },

  crearMaterial: async (datos: NuevoMaterial): Promise<Material> => {
    const form = new FormData();
    form.append('titulo', datos.titulo);
    if (datos.descripcion) form.append('descripcion', datos.descripcion);
    form.append('tipo', datos.tipo);
    form.append('nivel', datos.nivel);
    if (datos.clase) form.append('clase', String(datos.clase));
    if (datos.url) form.append('url', datos.url);
    if (datos.archivo) form.append('archivo', datos.archivo);
    try {
      const res = await axios.post(`${API_URL}/materiales/`, form, {
        headers: { ...getAuthHeaders(), 'Content-Type': 'multipart/form-data' },
      });
      return res.data;
    } catch (e) {
      throw new Error(extraerError(e));
    }
  },

  editarMaterial: async (id: number, cambios: Partial<{ titulo: string; descripcion: string; nivel: string; clase: number | null; activo: boolean; url: string }>): Promise<Material> => {
    try {
      const res = await axios.patch(`${API_URL}/materiales/${id}/`, cambios, { headers: getAuthHeaders() });
      return res.data;
    } catch (e) {
      throw new Error(extraerError(e));
    }
  },

  eliminarMaterial: async (id: number): Promise<void> => {
    try {
      await axios.delete(`${API_URL}/materiales/${id}/`, { headers: getAuthHeaders() });
    } catch (e) {
      throw new Error(extraerError(e));
    }
  },
};
