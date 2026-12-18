// Generación de los archivos de un certificado en el navegador: arma el documento desde el snapshot, trae firma, logo
// y comprobantes del bucket, genera Excel / PDF, los guarda en el bucket (si puede editar) y los baja a la computadora.
import { supabase } from './supabase.js';
import { documentoCertificado, nombreArchivo } from './documento.js';
import { descargar, guardarEnDisco, subir, tipoArchivo } from './archivos.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Documento del certificado; falla si el snapshot no cierra contra los totales guardados. */
export function documento(ctx, certificado) {
  const doc = documentoCertificado({ proyecto: ctx.proyecto, certificado, certificados: ctx.certificados, items: ctx.items, tarifas: ctx.tarifas });
  if (doc.controles.length) throw new Error(`El certificado no cierra contra sus totales guardados: ${doc.controles.join('; ')}`);
  return doc;
}

async function imagenDelBucket(ruta) {
  const tipo = tipoArchivo(ruta);
  if (!ruta || (tipo !== 'png' && tipo !== 'jpg')) return null;
  const bytes = await descargar(ruta);
  const blob = new Blob([bytes], { type: tipo === 'png' ? 'image/png' : 'image/jpeg' });
  const bmp = await createImageBitmap(blob);
  const base64 = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob); });
  return { bytes, tipo, extension: tipo === 'jpg' ? 'jpeg' : 'png', base64, width: bmp.width, height: bmp.height };
}

/** Firma y logo del cliente (si están cargados). Un error al leerlos no frena la generación: se avisa. */
async function imagenes(ctx, avisos) {
  const leer = async (ruta, nombre) => {
    try { return await imagenDelBucket(ruta); } catch (e) { avisos.push(`No se pudo leer ${nombre}: ${e.message}`); return null; }
  };
  const firma = await leer(ctx.proyecto.firma_ruta, 'la firma');
  if (!firma) avisos.push('Sin firma del apoderado: el certificado sale sin firmar.');
  return { firma, logo: await leer(ctx.proyecto.datos?.logo_ruta, 'el logo del cliente') };
}

async function guardar(ctx, certificado, campo, blob, nombre) {
  if (!ctx.editor) return;
  const ruta = `${ctx.proyecto.id}/certificados/${certificado.numero}/${nombre.replace(/[^\w.-]+/g, '_')}`;
  await subir(ruta, new File([blob], nombre, { type: blob.type }));
  const r = await supabase.from('op_certificados').update({ [campo]: ruta }).eq('id', certificado.id);
  if (r.error) throw r.error;
}

/** Excel en formato del cliente. Devuelve los avisos. */
export async function generarExcel(ctx, certificado, { bajar = true } = {}) {
  const avisos = [];
  const doc = documento(ctx, certificado);
  const { excelCertificado } = await import('./salidas/excel.js');
  const img = await imagenes(ctx, avisos);
  const blob = new Blob([await excelCertificado(doc, img)], { type: XLSX });
  const nombre = nombreArchivo(doc, 'xlsx');
  await guardar(ctx, certificado, 'excel_ruta', blob, nombre);
  if (bajar) guardarEnDisco(blob, nombre);
  return avisos;
}

/** PDF firmado con los comprobantes a continuación. Devuelve los avisos (comprobantes que faltan o no se pudieron adjuntar). */
export async function generarPdf(ctx, certificado, { bajar = true } = {}) {
  const avisos = [];
  const doc = documento(ctx, certificado);
  const { pdfCertificado } = await import('./salidas/pdf.js');
  const img = await imagenes(ctx, avisos);
  const porId = new Map(ctx.reembolsables.map((r) => [r.id, r]));
  const comprobantes = [];
  const sinArchivo = [];
  for (const x of doc.reembolsables) {
    const etiqueta = `${x.proveedor} ${x.comprobante}`;
    const ruta = porId.get(x.reembolsable_id)?.archivo_ruta;
    const tipo = tipoArchivo(ruta);
    if (!ruta) { sinArchivo.push(etiqueta); continue; }
    if (!tipo) { avisos.push(`${etiqueta}: el archivo no es PDF ni imagen, no se adjunta.`); continue; }
    try { comprobantes.push({ etiqueta, tipo, bytes: await descargar(ruta) }); } catch (e) { avisos.push(`${etiqueta}: no se pudo leer (${e.message}).`); }
  }
  if (sinArchivo.length) avisos.push(`${sinArchivo.length} de ${doc.reembolsables.length} comprobantes sin archivo cargado (no se adjuntan): ${sinArchivo.join(', ')}.`);
  const res = await pdfCertificado(doc, { ...img, comprobantes });
  avisos.push(...res.avisos);
  const blob = new Blob([res.bytes], { type: 'application/pdf' });
  const nombre = nombreArchivo(doc, 'pdf');
  await guardar(ctx, certificado, 'pdf_ruta', blob, nombre);
  if (bajar) guardarEnDisco(blob, nombre);
  return avisos;
}
