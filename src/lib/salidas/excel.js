// Excel del certificado en el formato que recibe el cliente (Rev2 del Cert. 1): Resumen, Detalle Cantidades y Reembolsables,
// con fórmulas vivas entre pestañas y su resultado ya calculado (se ve bien aunque no se recalcule al abrir).
import { round2 } from '../calculo/fechas.js';

const OSCURO = 'FF2F5597';
const CLARO = 'FF8EA9DB';
const BLANCO = 'FFFFFFFF';
const AZUL = 'FF0000FF';
const VERDE = 'FF008000';
const USD = '[$USD]\\ #,##0.00;\\-[$USD]\\ #,##0.00';
const ARS = '#,##0.00';
const FECHA = 'dd/mm/yyyy';

const RESUMEN = 'Resumen Certificación';
const DETALLE = 'Detalle Cantidades';
const REEMB = 'Reembolsables';
const ref = (hoja) => `'${hoja}'`;

const fino = { style: 'thin' };
const medio = { style: 'medium' };
const relleno = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const todo = (b) => ({ top: b, bottom: b, left: b, right: b });
/** Fecha ISO → Date en UTC (Excel la muestra sin corrimiento de huso). */
const aFecha = (iso) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const f = (formula, result) => ({ formula, result });

function estilo(celda, { bold, size, italic, color, fill, fmt, h, v = 'middle', wrap, border } = {}) {
  celda.font = { name: 'Calibri', size: size ?? 11, bold: !!bold, italic: !!italic, ...(color ? { color: { argb: color } } : {}) };
  if (fill) celda.fill = relleno(fill);
  if (fmt) celda.numFmt = fmt;
  celda.alignment = { horizontal: h, vertical: v, wrapText: !!wrap };
  if (border) celda.border = border;
}

/**
 * Genera el .xlsx. `doc` = documentoCertificado(); `imagenes` = { firma, logo } con { base64 (data URL), extension, width, height }.
 * Devuelve un ArrayBuffer/Buffer.
 */
export async function excelCertificado(doc, imagenes = {}) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = doc.emisor;
  wb.created = new Date();

  const nFilas = doc.resumen.length;
  const r0 = 10; // primera fila de conceptos en el Resumen
  const rUlt = r0 + nFilas - 1; // última fila de conceptos
  const rReemb = rUlt + 1;
  const rTot = rReemb + 1;
  const rTotCert = rTot + 2;

  const det0 = 5;
  const detUlt = det0 + Math.max(doc.lineas.length, 1) - 1;
  const detTot = detUlt + 1;

  const re0 = 5;
  const reUlt = re0 + Math.max(doc.reembolsables.length, 1) - 1;
  const reTot = reUlt + 1;
  const reFee = reTot + 1;
  const reTotFee = reFee + 1;

  // ── Resumen ────────────────────────────────────────────────────────────────
  const ws = wb.addWorksheet(RESUMEN, {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.2, right: 0.2, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 } },
  });
  [2.5, 16.8, 53, 20.6, 8, 15.4, 13, 18.5, 21.4, 18, 18, 5.5].forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  ws.mergeCells('B2:I2');
  ws.getCell('B2').value = 'TABLA RESUMEN CERTIFICADO DE AVANCE DEL PROYECTO';
  estilo(ws.getCell('B2'), { bold: true, size: 12, h: 'center' });
  ws.mergeCells('B4:I4');
  ws.getCell('B4').value = `PROYECTO: ${doc.proyectoCliente}`;
  estilo(ws.getCell('B4'), { bold: true, size: 16, h: 'center' });
  ws.getRow(4).height = 21;
  ws.getCell('B6').value = 'Certificado:';
  estilo(ws.getCell('B6'), { bold: true, h: 'right' });
  ws.getCell('C6').value = doc.numero;
  estilo(ws.getCell('C6'), { bold: true, h: 'left' });
  ws.getCell('B8').value = 'Periodo certificación:';
  estilo(ws.getCell('B8'), { bold: true, h: 'right' });
  ws.getCell('C8').value = doc.periodo;
  estilo(ws.getCell('C8'), { bold: true, h: 'left' });

  ws.mergeCells('F8:H8');
  ws.mergeCells('I8:K8');
  for (const [c, t] of [['F8', 'CANTIDADES'], ['I8', 'CERTIFICADO EN USD']]) {
    ws.getCell(c).value = t;
    estilo(ws.getCell(c), { bold: true, color: BLANCO, fill: OSCURO, h: 'center', wrap: true, border: todo(medio) });
  }
  const titulos = { D: 'Tarifa Contractual', E: 'UM', F: 'ANTERIOR', G: 'ACTUAL', H: 'ACUMULADO', I: 'ANTERIOR', J: 'ACTUAL', K: 'ACUMULADO' };
  ws.getRow(9).height = 31.25;
  for (const [c, t] of Object.entries(titulos)) {
    ws.getCell(`${c}9`).value = t;
    estilo(ws.getCell(`${c}9`), {
      bold: true, color: BLANCO, fill: OSCURO, h: 'center', wrap: true,
      border: { top: medio, left: ['F', 'I'].includes(c) ? medio : fino, right: ['H', 'K'].includes(c) ? medio : undefined },
    });
  }
  ws.getCell('C9').fill = relleno(OSCURO);

  const detA = `${ref(DETALLE)}!$A$${det0}:$A$${detUlt}`;
  const detF = `${ref(DETALLE)}!$F$${det0}:$F$${detUlt}`;
  const detG = `${ref(DETALLE)}!$G$${det0}:$G$${detUlt}`;
  const filaConcepto = (r, { etiqueta, tarifa, unidad, anterior, actual, fActual, primera, ultima }) => {
    ws.getRow(r).height = 20.15;
    const acumulado = round2(anterior + actual);
    const valores = {
      C: etiqueta, D: tarifa, E: unidad, F: anterior, G: f(fActual, actual), H: f(`+G${r}+F${r}`, acumulado),
      I: f(`+F${r}*$D${r}`, round2(anterior * tarifa)), J: f(`+G${r}*$D${r}`, round2(actual * tarifa)), K: f(`+H${r}*$D${r}`, round2(acumulado * tarifa)),
    };
    for (const [c, v] of Object.entries(valores)) {
      const cel = ws.getCell(`${c}${r}`);
      cel.value = v;
      const montoCol = ['D', 'I', 'J', 'K'].includes(c);
      estilo(cel, {
        bold: true, color: BLANCO, fill: CLARO, h: c === 'C' ? 'left' : montoCol ? undefined : 'center',
        fmt: montoCol ? USD : c === 'G' || c === 'H' ? (unidad === 'UN' ? '#,##0.00' : '0') : undefined,
        border: {
          top: primera ? fino : undefined, bottom: ultima ? fino : undefined,
          left: ['C', 'D', 'E', 'I'].includes(c) ? fino : undefined, right: ['E', 'H', 'K'].includes(c) ? fino : undefined,
        },
      });
    }
  };
  doc.resumen.forEach((fila, i) => {
    const r = r0 + i;
    filaConcepto(r, {
      etiqueta: fila.etiqueta, tarifa: fila.tarifa, unidad: fila.unidad ?? 'DIA', anterior: fila.anterior, actual: fila.actual,
      fActual: `SUMIFS(${detF},${detA},$C${r},${detG},$D${r})`, primera: i === 0, ultima: false,
    });
  });
  filaConcepto(rReemb, {
    etiqueta: `Reembolsables (incluye fee del ${Math.round(doc.feePct * 10000) / 100}%)`, tarifa: 1, unidad: 'UN',
    anterior: doc.filaReembolsables.anterior, actual: doc.filaReembolsables.actual, fActual: `${ref(REEMB)}!$I$${reTotFee}`, primera: false, ultima: true,
  });

  ws.getRow(rTot).height = 20.75;
  ws.mergeCells(`C${rTot}:E${rTot}`);
  ws.getCell(`C${rTot}`).value = ' TOTALES';
  const totI = round2(doc.totales.anterior);
  const totJ = doc.totales.total;
  for (const c of ['C', 'F', 'G', 'H', 'I', 'J', 'K']) {
    const cel = ws.getCell(`${c}${rTot}`);
    if (c === 'I') cel.value = f(`SUM(I${r0}:I${rReemb})`, totI);
    if (c === 'J') cel.value = f(`SUM(J${r0}:J${rReemb})`, totJ);
    if (c === 'K') cel.value = f(`SUM(K${r0}:K${rReemb})`, round2(totI + totJ));
    estilo(cel, { bold: true, color: BLANCO, fill: OSCURO, h: c === 'C' ? 'center' : undefined, fmt: ['I', 'J', 'K'].includes(c) ? USD : undefined, border: { top: fino, bottom: fino, left: c === 'C' || c === 'I' ? fino : undefined, right: c === 'H' || c === 'K' ? fino : undefined } });
  }

  ws.getRow(rTotCert).height = 19;
  ws.getCell(`C${rTotCert}`).value = 'TOTAL CERTIFICACIÓN - USD';
  ws.getCell(`J${rTotCert}`).value = f(`+J${rTot}`, totJ);
  for (const c of ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']) {
    estilo(ws.getCell(`${c}${rTotCert}`), {
      bold: true, size: 12, color: BLANCO, fill: OSCURO, h: c === 'C' ? 'left' : undefined, fmt: c === 'J' ? USD : undefined,
      border: { top: c === 'C' ? medio : fino, bottom: c === 'C' ? medio : fino, left: c === 'C' ? medio : undefined, right: c === 'K' ? fino : undefined },
    });
  }

  const rNota = rTotCert + 3;
  ws.getCell(`C${rNota}`).value = `Importes sin IVA, expresados en USD. Ver pestañas "${DETALLE}" y "${REEMB}".`;
  estilo(ws.getCell(`C${rNota}`), { italic: true, size: 9, h: 'left' });

  const rFirma = rNota + 6;
  ws.mergeCells(`C${rFirma}:D${rFirma}`);
  ws.mergeCells(`H${rFirma}:K${rFirma}`);
  ws.getCell(`C${rFirma}`).value = `FIRMA ${doc.firmaCliente.toUpperCase()}`;
  ws.getCell(`H${rFirma}`).value = `FIRMA  ${doc.emisor.toUpperCase()}`;
  for (const c of [`C${rFirma}`, `H${rFirma}`]) estilo(ws.getCell(c), { bold: true, h: 'center', border: { top: fino } });
  if (doc.firmante) {
    ws.mergeCells(`H${rFirma + 1}:K${rFirma + 1}`);
    ws.getCell(`H${rFirma + 1}`).value = doc.firmante;
    estilo(ws.getCell(`H${rFirma + 1}`), { h: 'center', size: 10 });
  }
  const ultimaFila = rFirma + 2;
  ws.pageSetup.printArea = `A1:L${ultimaFila}`;

  const poner = (img, col, row, alto) => {
    if (!img?.base64) return;
    const id = wb.addImage({ base64: img.base64, extension: img.extension ?? 'png' });
    const escala = alto / (img.height || alto);
    ws.addImage(id, { tl: { col, row }, ext: { width: Math.round((img.width || alto * 3) * escala), height: alto } });
  };
  poner(imagenes.logo, 9, 1, 50);
  poner(imagenes.firma, 7.6, rFirma - 6, 90);

  // ── Detalle Cantidades ─────────────────────────────────────────────────────
  const wd = wb.addWorksheet(DETALLE, {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  [32, 24, 26, 13, 13, 8, 18, 18].forEach((w, i) => { wd.getColumn(i + 1).width = w; });
  wd.getCell('A1').value = 'DETALLE DE CANTIDADES – CONCEPTOS TARIFADOS';
  estilo(wd.getCell('A1'), { bold: true, size: 12 });
  wd.getCell('A2').value = `Certificado N.º ${doc.numero} · Período ${doc.periodo} · ${doc.emisor} · Importes sin IVA`;
  estilo(wd.getCell('A2'), { italic: true, size: 10 });
  const encabezado = (hoja, fila, textos) => {
    hoja.getRow(fila).height = 32;
    textos.forEach((t, i) => {
      const cel = hoja.getRow(fila).getCell(i + 1);
      cel.value = t;
      estilo(cel, { bold: true, color: BLANCO, fill: OSCURO, h: 'center', wrap: true, border: todo(fino) });
    });
  };
  encabezado(wd, 4, ['Concepto', 'Detalle', 'Company Man', 'Fecha inicio', 'Fecha fin', 'Días', 'Tarifa contractual', 'Importe USD']);

  const etiquetasUnicas = new Map();
  for (const fila of doc.resumen) etiquetasUnicas.set(fila.etiqueta, (etiquetasUnicas.get(fila.etiqueta) ?? 0) + 1);
  const tarifaDe = new Map(doc.resumen.map((fila) => [fila.etiqueta, fila.tarifa]));
  doc.lineas.forEach((l, i) => {
    const r = det0 + i;
    const tarifaFormula = etiquetasUnicas.get(l.etiqueta) === 1 && tarifaDe.get(l.etiqueta) === l.tarifa;
    const valores = [
      l.etiqueta, l.detalle, l.persona, aFecha(l.desde), aFecha(l.hasta), f(`E${r}-D${r}+1`, l.dias),
      tarifaFormula ? f(`INDEX(${ref(RESUMEN)}!$D$${r0}:$D$${rUlt},MATCH(A${r},${ref(RESUMEN)}!$C$${r0}:$C$${rUlt},0))`, l.tarifa) : l.tarifa,
      f(`F${r}*G${r}`, l.importe),
    ];
    valores.forEach((v, j) => {
      const cel = wd.getRow(r).getCell(j + 1);
      cel.value = v;
      estilo(cel, {
        color: j === 3 || j === 4 ? AZUL : j === 6 && tarifaFormula ? VERDE : undefined,
        fmt: j === 3 || j === 4 ? FECHA : j === 5 ? '0' : j >= 6 ? USD : undefined,
        h: j >= 3 && j <= 5 ? 'center' : undefined, border: todo(fino),
      });
    });
  });
  wd.getCell(`A${detTot}`).value = 'TOTAL CONCEPTOS TARIFADOS';
  wd.getCell(`F${detTot}`).value = f(`SUM(F${det0}:F${detUlt})`, doc.lineas.reduce((s, l) => s + l.dias, 0));
  wd.getCell(`H${detTot}`).value = f(`SUM(H${det0}:H${detUlt})`, doc.totales.tarifados);
  for (let j = 1; j <= 8; j++) estilo(wd.getRow(detTot).getCell(j), { bold: true, fill: CLARO, fmt: j === 8 ? USD : j === 6 ? '0' : undefined, h: j === 6 ? 'center' : undefined, border: todo(fino) });
  wd.getCell(`A${detTot + 1}`).value = 'Control: total igual al certificado actual de la pestaña Resumen (debe dar 0) →';
  estilo(wd.getCell(`A${detTot + 1}`), { italic: true, size: 10 });
  wd.getCell(`H${detTot + 1}`).value = f(`H${detTot}-SUM(${ref(RESUMEN)}!$J$${r0}:$J$${rUlt})`, 0);
  estilo(wd.getCell(`H${detTot + 1}`), { fmt: USD });
  notas(wd, detTot + 3, doc.notasDetalle);

  // ── Reembolsables ──────────────────────────────────────────────────────────
  const wr = wb.addWorksheet(REEMB, {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  [12, 30, 22, 11, 32, 48, 20, 14, 18].forEach((w, i) => { wr.getColumn(i + 1).width = w; });
  const pct = `${Math.round(doc.feePct * 10000) / 100}%`;
  wr.getCell('A1').value = `GASTOS REEMBOLSABLES (incluye Fee Terra Mare ${pct})`;
  estilo(wr.getCell('A1'), { bold: true, size: 12 });
  wr.getCell('A2').value = `Certificado N.º ${doc.numero} · Período ${doc.periodo} · Importes netos de IVA${doc.referenciaReembolsables ? ` (${doc.referenciaReembolsables})` : ''}`;
  estilo(wr.getCell('A2'), { italic: true, size: 10 });
  encabezado(wr, 4, ['Fecha', 'Proveedor', 'Comprobante', 'Ítem Anexo I', 'Company Man', 'Concepto', 'Importe neto s/IVA (ARS)', 'TC BNA divisa vendedor', 'Importe neto s/IVA (USD)']);
  doc.reembolsables.forEach((x, i) => {
    const r = re0 + i;
    const valores = [aFecha(x.fecha), x.proveedor, x.comprobante, x.item, x.personas, x.concepto, x.neto_ars, x.tc, f(`ROUND(G${r}/H${r},2)`, x.importe_usd)];
    valores.forEach((v, j) => {
      const cel = wr.getRow(r).getCell(j + 1);
      cel.value = v;
      estilo(cel, {
        color: j === 0 || j === 6 || j === 7 ? AZUL : undefined, fmt: j === 0 ? FECHA : j === 6 || j === 7 ? ARS : j === 8 ? USD : undefined,
        h: j === 0 || j === 3 ? 'center' : undefined, wrap: j === 5 || j === 4, border: todo(fino),
      });
    });
  });
  const totArs = round2(doc.reembolsables.reduce((s, x) => s + x.neto_ars, 0));
  const filaTotal = (r, texto, g, i, oscuro) => {
    wr.getCell(`A${r}`).value = texto;
    wr.getCell(`G${r}`).value = g;
    wr.getCell(`I${r}`).value = i;
    for (let j = 1; j <= 9; j++) {
      estilo(wr.getRow(r).getCell(j), {
        bold: true, color: oscuro ? BLANCO : undefined, fill: oscuro ? OSCURO : CLARO, fmt: j === 7 ? ARS : j === 9 ? USD : undefined, border: todo(fino),
      });
    }
  };
  filaTotal(reTot, 'Total reembolsables netos de IVA', f(`SUM(G${re0}:G${reUlt})`, totArs), f(`SUM(I${re0}:I${reUlt})`, doc.totales.reembolsables), false);
  wr.getCell(`A${reFee}`).value = `Fee Terra Mare${doc.referenciaFee ? ` (${doc.referenciaFee})` : ''} – ${pct} sobre reembolsables netos de IVA`;
  wr.getCell(`F${reFee}`).value = doc.feePct;
  wr.getCell(`G${reFee}`).value = f(`ROUND(G${reTot}*F${reFee},2)`, round2(totArs * doc.feePct));
  wr.getCell(`I${reFee}`).value = f(`ROUND(I${reTot}*F${reFee},2)`, doc.totales.fee);
  for (let j = 1; j <= 9; j++) {
    estilo(wr.getRow(reFee).getCell(j), { color: j === 6 ? AZUL : undefined, fmt: j === 6 ? '0%' : j === 7 ? ARS : j === 9 ? USD : undefined, h: j === 6 ? 'center' : undefined, border: todo(fino) });
  }
  filaTotal(reTotFee, `TOTAL REEMBOLSABLES + FEE → ${RESUMEN}, fila ${rReemb}`, f(`G${reTot}+G${reFee}`, round2(totArs + round2(totArs * doc.feePct))), f(`I${reTot}+I${reFee}`, doc.totales.reembolsablesConFee), true);
  notas(wr, reTotFee + 2, doc.notasReembolsables);

  return wb.xlsx.writeBuffer();
}

function notas(hoja, fila, lista) {
  hoja.getCell(`A${fila}`).value = 'Notas';
  estilo(hoja.getCell(`A${fila}`), { bold: true });
  lista.forEach((t, i) => {
    hoja.getCell(`A${fila + 1 + i}`).value = `• ${t}`;
    estilo(hoja.getCell(`A${fila + 1 + i}`), { size: 10 });
  });
}
