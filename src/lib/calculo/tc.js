// Tipo de cambio BNA divisa vendedor. `serie` = [{ fecha: 'AAAA-MM-DD', valor }] (tabla serie_usd), solo días hábiles.

const ordenada = (serie) =>
  (serie ?? []).map((s) => ({ fecha: s.fecha, valor: Number(s.valor) })).filter((s) => s.valor > 0).sort((a, b) => a.fecha.localeCompare(b.fecha));

function ultimoHasta(serie, fecha, incluida) {
  let elegido = null;
  for (const s of ordenada(serie)) {
    if (incluida ? s.fecha <= fecha : s.fecha < fecha) elegido = s;
    else break;
  }
  return elegido;
}

/**
 * TC para la fecha de un comprobante: el de ese día o, si no hay cotización (fin de semana, feriado),
 * el del último día hábil anterior con dato. `provisorio` = todavía no hay ninguna cotización posterior a la
 * fecha, así que no se sabe si ese día habrá dato (ej. un comprobante de hoy antes de que se publique).
 */
export function tcParaFecha(serie, fecha) {
  const s = ultimoHasta(serie, fecha, true);
  if (!s) return null;
  const hayPosterior = ordenada(serie).some((x) => x.fecha > fecha);
  return { valor: s.valor, fecha: s.fecha, provisorio: s.fecha < fecha && !hayPosterior };
}

/** TC de la factura: BNA divisa vendedor del día hábil anterior a la emisión. */
export function tcFactura(serie, fechaEmision) {
  const s = ultimoHasta(serie, fechaEmision, false);
  return s ? { valor: s.valor, fecha: s.fecha } : null;
}

const numeroAr = (t) => {
  const s = String(t ?? '').trim();
  if (!s) return null;
  const v = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(v) ? v : null;
};

/**
 * CSV del histórico del BNA: `Moneda;Fecha cotizacion;Compra;Venta;` con coma decimal y fechas d/m/aaaa.
 * Devuelve [{ fecha, compra, venta }] ordenado; ignora encabezados y renglones que no son de dólar.
 */
export function parsearCsvBna(texto) {
  const filas = [];
  for (const linea of String(texto ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const c = linea.split(';').map((x) => x.trim());
    if (c.length < 4) continue;
    const m = c[1].match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) continue;
    if (c[0] && !/d[oó]lar|usd/i.test(c[0])) continue;
    const venta = numeroAr(c[3]);
    if (!(venta > 0)) continue;
    filas.push({ fecha: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, compra: numeroAr(c[2]), venta });
  }
  const unicas = new Map(filas.map((f) => [f.fecha, f]));
  return [...unicas.values()].sort((a, b) => a.fecha.localeCompare(b.fecha));
}
