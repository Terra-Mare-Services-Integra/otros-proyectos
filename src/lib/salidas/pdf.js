// PDF del certificado: Resumen (con la firma del apoderado), Detalle de cantidades y Reembolsables, y a continuación
// los comprobantes en el orden de la tabla. Se arma en el navegador con @cantoo/pdf-lib (sin servidor).
import { monto, fecha } from '../formato.js';

const A4 = [841.89, 595.28]; // apaisado
const M = 36;
const OSCURO = [0.184, 0.333, 0.592];
const CLARO = [0.863, 0.902, 0.949];
const GRIS = [0.35, 0.35, 0.35];

// Helvetica estándar solo codifica WinAnsi: reemplaza lo demás para que pdf-lib no falle.
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const limpiar = (s) => String(s ?? '')
  .replace(/→/g, '->').replace(/≠/g, '<>').replace(/[\u2009\u202f]/g, ' ')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => (WIN_ANSI_EXTRA.includes(c) ? c : '?'));

// Textos de una página en orden, tal como están escritos en su contenido; null si no se puede leer.
function textosDePagina(origen, pagina, decodificar) {
  try {
    const c = pagina.node.Contents();
    const partes = c?.asArray ? c.asArray().map((ref) => origen.context.lookup(ref)) : [c];
    const contenido = partes.map((p) => new TextDecoder('latin1').decode(decodificar(p).decode())).join('\n');
    return [...contenido.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => m[1]);
  } catch { return null; }
}

/** Índices de las páginas a adjuntar: saltea DUPLICADO y TRIPLICADO solo si repiten, texto por texto, una página ORIGINAL. */
function paginasSinCopias(origen, decodificar) {
  const originales = new Set();
  return origen.getPages().flatMap((pagina, i) => {
    const textos = textosDePagina(origen, pagina, decodificar);
    const rotulo = textos?.find((t) => /^(ORIGINAL|DUPLICADO|TRIPLICADO)$/.test(t));
    if (!rotulo) return [i];
    const resto = JSON.stringify(textos.filter((t) => t !== rotulo));
    if (rotulo === 'ORIGINAL') originales.add(resto);
    else if (originales.has(resto)) return [];
    return [i];
  });
}

/**
 * Genera el PDF. `doc` = documentoCertificado().
 * `archivos` = { firma, logo: { bytes, tipo: 'png'|'jpg' }, comprobantes: [{ etiqueta, bytes, tipo: 'pdf'|'png'|'jpg' }] }.
 * Devuelve { bytes, avisos } (avisos = comprobantes que no se pudieron adjuntar).
 */
export async function pdfCertificado(doc, archivos = {}) {
  const { PDFDocument, StandardFonts, rgb, decodePDFRawStream } = await import('@cantoo/pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(limpiar(`Certificado N.º ${doc.numero} - ${doc.periodo}`));
  pdf.setAuthor(limpiar(doc.emisor));
  const fuentes = {
    normal: await pdf.embedFont(StandardFonts.Helvetica),
    negrita: await pdf.embedFont(StandardFonts.HelveticaBold),
    italica: await pdf.embedFont(StandardFonts.HelveticaOblique),
  };
  const color = (c) => rgb(...c);
  const avisos = [];
  const imagen = async (a) => {
    if (!a?.bytes) return null;
    try { return a.tipo === 'jpg' ? await pdf.embedJpg(a.bytes) : await pdf.embedPng(a.bytes); } catch { return null; }
  };

  // ── utilidades de dibujo ──────────────────────────────────────────────────
  const ancho = (s, f, t) => fuentes[f].widthOfTextAtSize(limpiar(s), t);
  function envolver(s, f, t, w) {
    const salida = [];
    for (const parrafo of limpiar(s).split('\n')) {
      let linea = '';
      for (const palabra of parrafo.split(' ')) {
        const prueba = linea ? `${linea} ${palabra}` : palabra;
        if (ancho(prueba, f, t) <= w || !linea) linea = prueba;
        else { salida.push(linea); linea = palabra; }
      }
      salida.push(linea);
    }
    return salida;
  }
  function escribir(page, s, x, y, { f = 'normal', t = 9, c = [0, 0, 0], alinear = 'izq', w = 0 } = {}) {
    const txt = limpiar(s);
    const a = ancho(txt, f, t);
    const dx = alinear === 'der' ? w - a : alinear === 'centro' ? (w - a) / 2 : 0;
    page.drawText(txt, { x: x + dx, y, size: t, font: fuentes[f], color: color(c) });
  }
  const rect = (page, x, y, w, h, fill, borde = true) =>
    page.drawRectangle({ x, y, width: w, height: h, ...(fill ? { color: color(fill) } : {}), ...(borde ? { borderColor: color([0.55, 0.55, 0.55]), borderWidth: 0.5 } : {}) });

  const generadas = [];
  const nueva = () => { const p = pdf.addPage(A4); generadas.push(p); return p; };

  /** Tabla con encabezado repetido y salto de página. Devuelve { page, y } al terminar. */
  function tabla(page, y, columnas, filas, titulo) {
    const x0 = M;
    const tam = 8;
    const altoEnc = 24;
    const encabezado = (p, yy) => {
      let x = x0;
      for (const col of columnas) {
        rect(p, x, yy - altoEnc, col.w, altoEnc, OSCURO);
        const lineas = envolver(col.t, 'negrita', tam, col.w - 6);
        lineas.forEach((l, i) => escribir(p, l, x + 3, yy - altoEnc / 2 + (lineas.length - 1) * 4.5 - i * 9 - 3, { f: 'negrita', t: tam, c: [1, 1, 1], alinear: 'centro', w: col.w - 6 }));
        x += col.w;
      }
      return yy - altoEnc;
    };
    let p = page;
    let yy = encabezado(p, y);
    for (const fila of filas) {
      const f = fila.estilo === 'normal' || !fila.estilo ? 'normal' : 'negrita';
      // `span`: la primera celda ocupa varias columnas (rótulos de totales).
      const span = fila.span ?? 1;
      const cols = span > 1 ? [{ ...columnas[0], w: columnas.slice(0, span).reduce((s, c) => s + c.w, 0), a: 'izq' }, ...columnas.slice(span)] : columnas;
      const valores = span > 1 ? [fila.celdas[0], ...fila.celdas.slice(span)] : fila.celdas;
      const celdas = valores.map((v, i) => envolver(v ?? '', f, tam, cols[i].w - 6));
      const alto = Math.max(14, Math.max(...celdas.map((l) => l.length)) * 9.5 + 5);
      if (yy - alto < M + 24) {
        p = nueva();
        if (titulo) escribir(p, `${titulo} (continuación)`, M, A4[1] - M - 4, { f: 'negrita', t: 10 });
        yy = encabezado(p, A4[1] - M - 14);
      }
      let x = x0;
      const fondo = fila.estilo === 'oscuro' ? OSCURO : fila.estilo === 'total' ? CLARO : null;
      celdas.forEach((lineas, i) => {
        const col = cols[i];
        rect(p, x, yy - alto, col.w, alto, fondo);
        lineas.forEach((l, k) => escribir(p, l, x + 3, yy - 10 - k * 9.5, { f, t: tam, c: fila.estilo === 'oscuro' ? [1, 1, 1] : fila.colores?.[i] ?? [0, 0, 0], alinear: col.a ?? 'izq', w: col.w - 6 }));
        x += col.w;
      });
      yy -= alto;
    }
    return { page: p, y: yy };
  }
  function notas(page, y, lista) {
    let p = page;
    let yy = y - 16;
    escribir(p, 'Notas', M, yy, { f: 'negrita', t: 9 });
    yy -= 12;
    for (const n of lista) {
      for (const l of envolver(`• ${n}`, 'normal', 8, A4[0] - 2 * M)) {
        if (yy < M + 20) { p = nueva(); yy = A4[1] - M - 10; }
        escribir(p, l, M, yy, { t: 8 });
        yy -= 10.5;
      }
    }
    return { page: p, y: yy };
  }

  // ── Hoja 1: Resumen ───────────────────────────────────────────────────────
  const p1 = nueva();
  const W = A4[0] - 2 * M;
  let y = A4[1] - M;
  const logo = await imagen(archivos.logo);
  if (logo) {
    const h = 42;
    const w = (logo.width / logo.height) * h;
    p1.drawImage(logo, { x: A4[0] - M - w, y: y - h + 6, width: w, height: h });
  }
  escribir(p1, 'TABLA RESUMEN CERTIFICADO DE AVANCE DEL PROYECTO', M, y - 8, { f: 'negrita', t: 11, alinear: 'centro', w: W });
  escribir(p1, `PROYECTO: ${doc.proyectoCliente}`, M, y - 32, { f: 'negrita', t: 14, alinear: 'centro', w: W });
  escribir(p1, 'Certificado:', M, y - 58, { f: 'negrita', t: 10 });
  escribir(p1, String(doc.numero), M + 115, y - 58, { f: 'negrita', t: 10 });
  escribir(p1, 'Período certificación:', M, y - 74, { f: 'negrita', t: 10 });
  escribir(p1, doc.periodo, M + 115, y - 74, { f: 'negrita', t: 10 });

  const cols = [
    { t: 'Concepto', w: 190 }, { t: 'Tarifa Contractual', w: 84, a: 'der' }, { t: 'UM', w: 30, a: 'centro' },
    { t: 'ANTERIOR', w: 56, a: 'centro' }, { t: 'ACTUAL', w: 56, a: 'centro' }, { t: 'ACUMULADO', w: 62, a: 'centro' },
    { t: 'ANTERIOR', w: 99, a: 'der' }, { t: 'ACTUAL', w: 99, a: 'der' }, { t: 'ACUMULADO', w: 93.89, a: 'der' },
  ];
  // Fila de grupos (CANTIDADES / CERTIFICADO EN USD) sobre el encabezado.
  const yGrupo = y - 92;
  const xCant = M + 190 + 84 + 30;
  rect(p1, xCant, yGrupo - 14, 174, 14, OSCURO);
  rect(p1, xCant + 174, yGrupo - 14, 291.89, 14, OSCURO);
  escribir(p1, 'CANTIDADES', xCant, yGrupo - 10, { f: 'negrita', t: 8, c: [1, 1, 1], alinear: 'centro', w: 174 });
  escribir(p1, 'CERTIFICADO EN USD', xCant + 174, yGrupo - 10, { f: 'negrita', t: 8, c: [1, 1, 1], alinear: 'centro', w: 291.89 });
  const usd = (n) => `USD ${monto(n)}`;
  const cant = (n, un) => (un === 'UN' ? monto(n) : String(n));
  const filasResumen = [
    ...doc.resumen.map((f) => ({ celdas: [f.etiqueta, usd(f.tarifa), f.unidad ?? 'DIA', cant(f.anterior), cant(f.actual), cant(f.acumulado), usd(f.importeAnterior), usd(f.importeActual), usd(f.importeAcumulado)] })),
    { celdas: [`Reembolsables (incluye fee del ${Math.round(doc.feePct * 10000) / 100}%)`, usd(1), 'UN', monto(doc.filaReembolsables.anterior), monto(doc.filaReembolsables.actual), monto(doc.filaReembolsables.acumulado), usd(doc.filaReembolsables.anterior), usd(doc.filaReembolsables.actual), usd(doc.filaReembolsables.acumulado)] },
    { estilo: 'oscuro', span: 6, celdas: ['TOTALES', '', '', '', '', '', usd(doc.totales.anterior), usd(doc.totales.total), usd(doc.totales.acumulado)] },
  ];
  let r = tabla(p1, yGrupo - 14, cols, filasResumen);
  y = r.y - 14;
  rect(p1, M, y - 20, W, 20, OSCURO);
  escribir(p1, 'TOTAL CERTIFICACIÓN - USD', M + 4, y - 14, { f: 'negrita', t: 11, c: [1, 1, 1] });
  escribir(p1, usd(doc.totales.total), M + W - 99 - 93.89, y - 14, { f: 'negrita', t: 11, c: [1, 1, 1], alinear: 'der', w: 95 });
  escribir(p1, 'Importes sin IVA, expresados en USD. Ver "Detalle de cantidades" y "Reembolsables".', M, y - 36, { f: 'italica', t: 8 });

  // Firmas
  const yFirma = M + 40;
  const anchoFirma = 250;
  const xCli = M + 40;
  const xTm = A4[0] - M - anchoFirma - 20;
  p1.drawLine({ start: { x: xCli, y: yFirma }, end: { x: xCli + anchoFirma, y: yFirma }, thickness: 0.6 });
  p1.drawLine({ start: { x: xTm, y: yFirma }, end: { x: xTm + anchoFirma, y: yFirma }, thickness: 0.6 });
  escribir(p1, `FIRMA ${doc.firmaCliente.toUpperCase()}`, xCli, yFirma - 12, { f: 'negrita', t: 9, alinear: 'centro', w: anchoFirma });
  escribir(p1, `FIRMA ${doc.emisor.toUpperCase()}`, xTm, yFirma - 12, { f: 'negrita', t: 9, alinear: 'centro', w: anchoFirma });
  if (doc.firmante) escribir(p1, doc.firmante, xTm, yFirma - 24, { t: 8, alinear: 'centro', w: anchoFirma });
  const firma = await imagen(archivos.firma);
  if (firma) {
    const w = Math.min(anchoFirma, (firma.width / firma.height) * 70);
    p1.drawImage(firma, { x: xTm + (anchoFirma - w) / 2, y: yFirma + 2, width: w, height: (firma.height / firma.width) * w });
  }

  // ── Hoja 2: Detalle de cantidades ─────────────────────────────────────────
  let p = nueva();
  y = A4[1] - M;
  escribir(p, 'DETALLE DE CANTIDADES – CONCEPTOS TARIFADOS', M, y - 8, { f: 'negrita', t: 11 });
  escribir(p, `Certificado N.º ${doc.numero} · Período ${doc.periodo} · ${doc.emisor} · Importes sin IVA`, M, y - 22, { f: 'italica', t: 8 });
  const colsDet = [
    { t: 'Concepto', w: 170 }, { t: 'Detalle', w: 120 }, { t: 'Company Man', w: 150 }, { t: 'Fecha inicio', w: 62, a: 'centro' },
    { t: 'Fecha fin', w: 62, a: 'centro' }, { t: 'Días', w: 40, a: 'centro' }, { t: 'Tarifa contractual', w: 84.89, a: 'der' }, { t: 'Importe USD', w: 81, a: 'der' },
  ];
  const AZUL = [0, 0, 0.8];
  const tintaDet = [[0, 0, 0], [0, 0, 0], [0, 0, 0], AZUL, AZUL, [0, 0, 0], [0, 0.45, 0], [0, 0, 0]];
  r = tabla(p, y - 32, colsDet, [
    ...doc.lineas.map((l) => ({ colores: tintaDet, celdas: [l.etiqueta, l.detalle, l.persona, fecha(l.desde), fecha(l.hasta), String(l.dias), usd(l.tarifa), usd(l.importe)] })),
    { estilo: 'total', span: 5, celdas: ['TOTAL CONCEPTOS TARIFADOS', '', '', '', '', String(doc.lineas.reduce((s, l) => s + l.dias, 0)), '', usd(doc.totales.tarifados)] },
  ], 'Detalle de cantidades');
  notas(r.page, r.y, doc.notasDetalle);

  // ── Hoja 3: Reembolsables ─────────────────────────────────────────────────
  p = nueva();
  y = A4[1] - M;
  const pct = `${Math.round(doc.feePct * 10000) / 100}%`;
  escribir(p, `GASTOS REEMBOLSABLES (incluye Fee Terra Mare ${pct})`, M, y - 8, { f: 'negrita', t: 11 });
  escribir(p, `Certificado N.º ${doc.numero} · Período ${doc.periodo} · Importes netos de IVA${doc.referenciaReembolsables ? ` (${doc.referenciaReembolsables})` : ''}`, M, y - 22, { f: 'italica', t: 8 });
  const colsRe = [
    { t: 'Fecha', w: 52, a: 'centro' }, { t: 'Proveedor', w: 108 }, { t: 'Comprobante', w: 92 }, { t: 'Ítem', w: 30, a: 'centro' },
    { t: 'Company Man', w: 110 }, { t: 'Concepto', w: 151.89 }, { t: 'Neto s/IVA (ARS)', w: 82, a: 'der' }, { t: 'TC BNA', w: 54, a: 'der' }, { t: 'Neto s/IVA (USD)', w: 90, a: 'der' },
  ];
  const tintaRe = [AZUL, [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], AZUL, AZUL, [0, 0, 0]];
  const totArs = doc.reembolsables.reduce((s, x) => s + x.neto_ars, 0);
  r = tabla(p, y - 32, colsRe, [
    ...doc.reembolsables.map((x) => ({ colores: tintaRe, celdas: [fecha(x.fecha), x.proveedor, x.comprobante, x.item, x.personas, x.concepto, monto(x.neto_ars), monto(x.tc), usd(x.importe_usd)] })),
    { estilo: 'total', span: 6, celdas: ['Total reembolsables netos de IVA', '', '', '', '', '', monto(totArs), '', usd(doc.totales.reembolsables)] },
    { span: 8, celdas: [`Fee Terra Mare${doc.referenciaFee ? ` (${doc.referenciaFee})` : ''} – ${pct} sobre reembolsables netos de IVA`, '', '', '', '', '', '', '', usd(doc.totales.fee)] },
    { estilo: 'oscuro', span: 8, celdas: ['TOTAL REEMBOLSABLES + FEE', '', '', '', '', '', '', '', usd(doc.totales.reembolsablesConFee)] },
  ], 'Reembolsables');
  notas(r.page, r.y, doc.notasReembolsables);

  // Pie de las hojas generadas
  generadas.forEach((pg, i) => {
    escribir(pg, `${doc.emisor} · Certificado N.º ${doc.numero} · ${doc.periodo}`, M, 18, { t: 7, c: GRIS });
    escribir(pg, `Hoja ${i + 1} de ${generadas.length}`, M, 18, { t: 7, c: GRIS, alinear: 'der', w: W });
  });

  // ── Comprobantes ──────────────────────────────────────────────────────────
  const comprobantes = archivos.comprobantes ?? [];
  for (const [i, comp] of comprobantes.entries()) {
    const pie = `Comprobante ${i + 1} de ${comprobantes.length} · ${comp.etiqueta}`;
    try {
      if (comp.tipo === 'pdf') {
        // Las facturas de ARCA vienen encriptadas (sin contraseña para abrirlas): con password '' se desencriptan al leer.
        // Con ignoreEncryption se copiaban sin desencriptar y las hojas salían en blanco.
        const origen = await PDFDocument.load(comp.bytes, { password: '' });
        const paginas = await pdf.copyPages(origen, paginasSinCopias(origen, decodePDFRawStream));
        for (const pg of paginas) {
          pdf.addPage(pg);
          escribir(pg, pie, 12, 6, { t: 6.5, c: GRIS });
        }
      } else {
        const img = comp.tipo === 'jpg' ? await pdf.embedJpg(comp.bytes) : await pdf.embedPng(comp.bytes);
        const pg = pdf.addPage([A4[1], A4[0]]);
        const max = [A4[1] - 2 * M, A4[0] - 2 * M - 20];
        const k = Math.min(max[0] / img.width, max[1] / img.height, 1);
        pg.drawImage(img, { x: (A4[1] - img.width * k) / 2, y: A4[0] - M - img.height * k, width: img.width * k, height: img.height * k });
        escribir(pg, pie, M, 18, { t: 7, c: GRIS });
      }
    } catch (e) {
      avisos.push(`${comp.etiqueta}: no se pudo adjuntar (${e.message}).`);
    }
  }

  return { bytes: await pdf.save(), avisos };
}
