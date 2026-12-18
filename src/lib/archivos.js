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

const TIPOS = { pdf: 'pdf', png: 'png', jpg: 'jpg', jpeg: 'jpg' };
/** Tipo de archivo para el PDF del certificado ('pdf' | 'png' | 'jpg'), por extensión; null si no se puede adjuntar. */
export const tipoArchivo = (ruta) => TIPOS[String(ruta ?? '').split('.').pop().toLowerCase()] ?? null;

/** Bytes de un archivo del bucket. */
export async function descargar(ruta) {
  const { data, error } = await supabase.storage.from(BUCKET).download(ruta);
  if (error) throw error;
  return new Uint8Array(await data.arrayBuffer());
}

/** Baja un Blob a la computadora del usuario. */
export function guardarEnDisco(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Prefijo único para nombres de archivo subidos. */
export const sello = () => Date.now().toString(36);
