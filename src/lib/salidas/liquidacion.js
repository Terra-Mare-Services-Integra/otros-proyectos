// Proforma de la liquidación de un Company Man: lo que tiene que facturarle a Terra Mare por el período.
// Se arma en el navegador con @cantoo/pdf-lib, A4 vertical, con los mismos datos que el recibo de la pantalla.
import { monto, fecha } from '../formato.js';

const A4 = [595.28, 841.89];
const M = 48;
const OSCURO = [0.184, 0.333, 0.592];
const CLARO = [0.94, 0.955, 0.975];
const GRIS = [0.42, 0.46, 0.53];
const LINEA = [0.79, 0.82, 0.87];

const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const limpiar = (s) => String(s ?? '')
  .replace(/→/g, '->').replace(/[\u2009\u202f]/g, ' ')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => (WIN_ANSI_EXTRA.includes(c) ? c : '?'));

/**
 * `l` = {
 *   emisor (Terra Mare), emisorCuit, proyecto, fechaEmision, nombre, identificacion, categoria, condicion,
 *   desde, hasta, dias, concepto (texto "en concepto de"), conceptos: [{ nombre, cantidad, tarifa, importe }],
 *   subtotal, iva (0 si no corresponde), ivaPct, total, notas: [texto]
 * }
 * Devuelve los bytes del PDF.
 */
export async function pdfLiquidacion(l) {
  const { PDFDocument, StandardFonts, rgb } = await import('@cantoo/pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(limpiar(`Proforma ${l.nombre} ${fecha(l.desde)} al ${fecha(l.hasta)}`));
  pdf.setAuthor(limpiar(l.emisor));
  const f = { n: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const page = pdf.addPage(A4);
  const W = A4[0] - 2 * M;
  const color = (c) => rgb(...c);
  const ancho = (s, fu, t) => f[fu].widthOfTextAtSize(limpiar(s), t);
  const txt = (s, x, y, { fu = 'n', t = 9, c = [0, 0, 0], der = false } = {}) =>
    page.drawText(limpiar(s), { x: der ? x - ancho(s, fu, t) : x, y, size: t, font: f[fu], color: color(c) });
  const linea = (y, c = LINEA, g = 0.6, x0 = M, x1 = M + W) => page.drawLine({ start: { x: x0, y }, end: { x: x1, y }, thickness: g, color: color(c) });
  const caja = (x, y, w, h, fill) => page.drawRectangle({ x, y, width: w, height: h, color: color(fill) });
  function envolver(s, fu, t, w) {
    const out = [];
    let ln = '';
    for (const p of limpiar(s).split(' ')) {
      const prueba = ln ? `${ln} ${p}` : p;
      if (ancho(prueba, fu, t) <= w || !ln) ln = prueba; else { out.push(ln); ln = p; }
    }
    out.push(ln);
    return out;
  }

  let y = A4[1] - M;
  // Encabezado
  txt('PROFORMA', M, y - 4, { fu: 'b', t: 20, c: OSCURO });
  txt('Liquidación de Company Man', M, y - 22, { t: 11, c: GRIS });
  txt(l.emisor, M + W, y - 4, { fu: 'b', t: 11, der: true });
  if (l.emisorCuit) txt(`CUIT ${l.emisorCuit}`, M + W, y - 17, { t: 9, der: true });
  txt(`Proyecto: ${l.proyecto}`, M + W, y - 29, { t: 9, c: GRIS, der: true });
  txt(`Fecha: ${fecha(l.fechaEmision)}`, M + W, y - 41, { t: 9, c: GRIS, der: true });
  y -= 50;
  linea(y, OSCURO, 2);

  // Datos
  y -= 8;
  const datos = [
    ['Company Man', l.nombre], ['CUIT / ID', l.identificacion || '-'], ['Categoría', l.categoria],
    ['Condición fiscal', l.condicion || '-'], ['Período', `${fecha(l.desde)} al ${fecha(l.hasta)}`], ['Días', String(l.dias)],
  ];
  const colW = W / 3;
  datos.forEach(([k, v], i) => {
    const x = M + (i % 3) * colW;
    const yy = y - Math.floor(i / 3) * 34;
    txt(k.toUpperCase(), x, yy - 10, { t: 7, c: GRIS });
    txt(v, x, yy - 23, { fu: i === 0 ? 'b' : 'n', t: 10 });
  });
  y -= 72;
  linea(y);

  // Factura a
  y -= 18;
  txt('FACTURAR A', M, y, { t: 7, c: GRIS });
  txt(l.emisor, M + 80, y, { fu: 'b', t: 10 });
  if (l.emisorCuit) txt(`CUIT ${l.emisorCuit}`, M + 80 + ancho(l.emisor, 'b', 10) + 12, y, { t: 10 });
  y -= 16;
  txt('EN CONCEPTO DE', M, y, { t: 7, c: GRIS });
  for (const ln of envolver(l.concepto, 'n', 10, W - 80)) { txt(ln, M + 80, y, { t: 10 }); y -= 13; }
  y -= 8;

  // Tabla de conceptos
  const cols = [
    { t: 'Concepto', w: W * 0.46 }, { t: 'Cantidad', w: W * 0.16, der: true },
    { t: 'Valor día (USD)', w: W * 0.19, der: true }, { t: 'Importe (USD)', w: W * 0.19, der: true },
  ];
  const fila = (valores, yy, { fu = 'n', c = [0, 0, 0] } = {}) => {
    let x = M;
    cols.forEach((col, i) => {
      if (col.der) txt(valores[i], x + col.w - 8, yy, { fu, c, der: true, t: 9 });
      else txt(valores[i], x + 8, yy, { fu, c, t: 9 });
      x += col.w;
    });
  };
  caja(M, y - 20, W, 20, OSCURO);
  fila(cols.map((c) => c.t.toUpperCase()), y - 13, { fu: 'b', c: [1, 1, 1] });
  y -= 20;
  for (const c of l.conceptos) {
    const apagado = !c.cantidad;
    fila([c.nombre, String(c.cantidad), monto(c.tarifa), monto(c.importe)], y - 14, { c: apagado ? [0.65, 0.68, 0.73] : [0, 0, 0] });
    y -= 20;
    linea(y);
  }
  caja(M, y - 20, W, 20, CLARO);
  fila(['Subtotal', String(l.dias), '', monto(l.subtotal)], y - 13, { fu: 'b' });
  y -= 20;
  if (l.iva) {
    fila([`IVA ${Math.round(l.ivaPct * 100)} %`, '', '', monto(l.iva)], y - 14);
    y -= 20;
    linea(y);
  }

  // Total
  y -= 14;
  const tw = 230;
  caja(M + W - tw, y - 30, tw, 30, OSCURO);
  txt('TOTAL A FACTURAR', M + W - tw + 12, y - 19, { fu: 'b', t: 9, c: [1, 1, 1] });
  txt(`USD ${monto(l.total)}`, M + W - 12, y - 20, { fu: 'b', t: 13, c: [1, 1, 1], der: true });
  y -= 52;

  for (const n of l.notas ?? []) {
    for (const ln of envolver(n, 'n', 8, W)) { txt(ln, M, y, { t: 8, c: GRIS }); y -= 11; }
    y -= 3;
  }

  // Pie
  linea(M + 14);
  txt('Proforma sin validez fiscal: indica lo que el Company Man debe facturar a Terra Mare por el período.', M, M, { t: 7, c: GRIS });
  return pdf.save();
}
