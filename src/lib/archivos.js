// Archivos del módulo en el bucket privado "otros-proyectos" (se abren con link firmado de 5 minutos).
import { supabase } from './supabase.js';
import { mensajeError } from './formato.js';

export const BUCKET = 'otros-proyectos';

const limpiar = (s) => String(s ?? 'archivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_');

/** Ruta dentro del bucket: <proyecto>/<carpeta>/<prefijo>-<nombre>. */
export const rutaArchivo = (proyectoId, carpeta, prefijo, nombre) => `${proyectoId}/${carpeta}/${prefijo}-${limpiar(nombre)}`;

export async function subir(ruta, archivo) {
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, archivo, { contentType: archivo.type || undefined, upsert: true });
  if (error) throw new Error(`${archivo.name}: ${error.message}`);
  return ruta;
}

export async function borrarArchivo(ruta) {
  if (!ruta) return;
  const { error } = await supabase.storage.from(BUCKET).remove([ruta]);
  if (error) throw error;
}

export async function urlFirmada(ruta, segundos = 300) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(ruta, segundos);
  if (error) throw error;
  return data?.signedUrl ?? null;
}

export async function abrir(ruta) {
  try {
    const url = await urlFirmada(ruta);
    if (url) window.open(url, '_blank', 'noopener');
  } catch (e) {
    alert(`No se pudo abrir el archivo: ${mensajeError(e)}`);
  }
}
