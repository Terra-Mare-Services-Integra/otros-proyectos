// Formato es-AR: punto de miles, coma decimal. Fechas dd/mm/aaaa.
const f2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const f4 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const f0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

const vacio = (v) => v == null || v === '' || !Number.isFinite(Number(v));

/** 12.345,67 (siempre 2 decimales). */
export const monto = (v) => (vacio(v) ? '—' : f2.format(Number(v)));
/** Tipo de cambio: hasta 4 decimales (1.529,5). */
export const tc = (v) => (vacio(v) ? '—' : f4.format(Number(v)));
/** Cantidades: sin decimales si son enteras. */
export const cantidad = (v) => (vacio(v) ? '—' : f0.format(Number(v)));
export const pct = (v) => (vacio(v) ? '—' : `${f0.format(Number(v) * 100)} %`);

export const fecha = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
export const fechaCorta = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const nombreMes = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
export const DIAS_SEMANA = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

/** Hoy en Argentina, como 'AAAA-MM-DD'. */
export const hoy = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });

/** Convierte un texto con formato argentino ("1.234,5") o normal a número; '' → null. */
export function aNumero(t) {
  if (t == null) return null;
  const s = String(t).trim();
  if (!s) return null;
  // "1.234,5" y "1.520" (miles con punto) → formato argentino; "1520.5" → formato normal.
  const limpio = s.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s;
  const v = Number(limpio);
  return Number.isFinite(v) ? v : null;
}

/** Mensaje legible de un error de Supabase / JS. */
export const mensajeError = (e) => e?.message ?? e?.error_description ?? String(e ?? 'Error desconocido');
