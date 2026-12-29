// Números inventados: certificado como documento (snapshot → Excel / PDF).
import test from 'node:test';
import assert from 'node:assert/strict';
import { certificar } from '../src/lib/calculo/certificacion.js';
import { anterioresA } from '../src/lib/proyecto.js';
import { cabeceraDelCertificado, documentoCertificado, itemsDelCertificado } from '../src/lib/documento.js';
import { excelCertificado } from '../src/lib/salidas/excel.js';
import { pdfCertificado } from '../src/lib/salidas/pdf.js';

const personal = [{ id: 'a', nombre: 'Persona A', categoria: 'local' }, { id: 'b', nombre: 'Persona B', categoria: 'extranjero' }];
const T = (orden, concepto, categoria, tarifa) => ({ concepto, categoria, tarifa, orden, etiqueta: `${concepto} ${categoria}`, vigente_desde: '2030-01-01' });
const tarifas = [T(1, 'offshore', 'local', 200), T(2, 'offshore', 'extranjero', 300), T(3, 'mob_demob', 'local', 100), T(4, 'mob_demob', 'extranjero', 150), T(5, 'overlap', 'local', 200), T(6, 'overlap', 'extranjero', 300)];
const movimientos = [
  { id: 'm1', persona_id: 'a', tipo: 'mob', desde: '2030-05-01', hasta: '2030-05-01' },
  { id: 'm2', persona_id: 'a', tipo: 'offshore', desde: '2030-05-02', hasta: null },
  { id: 'm3', persona_id: 'b', tipo: 'offshore', desde: '2030-05-10', hasta: '2030-05-12' },
];
const reembolsables = [
  { id: 'r1', proveedor: 'Prov 1', tipo_comprobante: 'FC A', numero: '1-1', item: 'R1', concepto: 'Pasaje', personas: ['a'], fecha: '2030-05-03', neto_ars: 100000, tc: 1000, tc_fecha: '2030-05-03', importe_usd: 100 },
  { id: 'r2', proveedor: 'Prov 2', tipo_comprobante: 'FC A', numero: '1-2', item: 'R2', concepto: '', personas: ['a', 'b'], fecha: '2030-06-02', neto_ars: 50500, tc: 1010, tc_fecha: '2030-06-02', importe_usd: 50 },
];
const proyecto = { id: 'p', nombre: 'Proyecto', cliente: 'Cliente SA', fee_pct: 0.1, datos: { proyecto_cliente: 'OBRA X', emisor: 'Emisor SA', firmante: 'Firmante' } };

// Simula guardar: certificado con totales + snapshot con ids.
function guardar(cert, numero, certificados, items, reemb) {
  const c = { id: `c${numero}`, numero, estado: 'borrador', ...cabeceraDelCertificado(cert) };
  const nuevos = itemsDelCertificado(cert, personal).map((i) => ({ ...i, certificado_id: c.id }));
  for (const r of cert.reembolsables) reemb.find((x) => x.id === r.id).certificado_id = c.id;
  return { certificados: [...certificados, c], items: [...items, ...nuevos] };
}

test('dos certificados seguidos: snapshot, anterior/acumulado y controles', () => {
  const reemb = reembolsables.map((r) => ({ ...r }));
  const c1 = certificar({ movimientos, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-05-01', hasta: '2030-05-31' });
  assert.equal(c1.totales.tarifados, 100 + 30 * 200 + 3 * 300);
  let s = guardar(c1, 1, [], [], reemb);
  const d1 = documentoCertificado({ proyecto, certificado: s.certificados[0], certificados: s.certificados, items: s.items, tarifas });
  assert.deepEqual(d1.controles, []);
  assert.equal(d1.totales.total, 7000 + 110);
  assert.equal(d1.reembolsables.length, 1);
  assert.ok(d1.notasDetalle.some((n) => n.startsWith('Persona A continúa a bordo')));

  const c2 = certificar({ movimientos, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-06-01', hasta: '2030-06-30', anteriores: anterioresA(2, s.certificados, s.items) });
  s = guardar(c2, 2, s.certificados, s.items, reemb);
  const d2 = documentoCertificado({ proyecto, certificado: s.certificados[1], certificados: s.certificados, items: s.items, tarifas });
  assert.deepEqual(d2.controles, []);
  const off = d2.resumen.find((f) => f.concepto === 'offshore' && f.categoria === 'local');
  assert.deepEqual([off.anterior, off.actual, off.acumulado], [30, 30, 60]);
  assert.deepEqual(d2.filaReembolsables, { anterior: 110, actual: 55, acumulado: 165 });
  assert.equal(d2.totales.anterior, 7110);
  assert.equal(d2.totales.total, 6055);
});

test('documento detecta un snapshot que no cierra contra los totales', () => {
  const reemb = reembolsables.map((r) => ({ ...r }));
  const c1 = certificar({ movimientos, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-05-01', hasta: '2030-05-31' });
  const s = guardar(c1, 1, [], [], reemb);
  s.certificados[0].total = 1;
  const d = documentoCertificado({ proyecto, certificado: s.certificados[0], certificados: s.certificados, items: s.items, tarifas });
  assert.ok(d.controles.some((t) => t.startsWith('total')));
});

test('Excel y PDF se generan con fórmulas y hojas esperadas', async () => {
  const reemb = reembolsables.map((r) => ({ ...r }));
  const c1 = certificar({ movimientos, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-05-01', hasta: '2030-05-31' });
  const s = guardar(c1, 1, [], [], reemb);
  const d = documentoCertificado({ proyecto, certificado: s.certificados[0], certificados: s.certificados, items: s.items, tarifas });
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await excelCertificado(d));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Resumen Certificación', 'Detalle Cantidades', 'Reembolsables']);
  const res = wb.getWorksheet('Resumen Certificación');
  const total = res.getColumn(10).values.find((v) => v?.formula?.startsWith('SUM(J'));
  assert.equal(total.result, d.totales.total);
  const { bytes, avisos } = await pdfCertificado(d, { comprobantes: [{ etiqueta: 'roto', tipo: 'pdf', bytes: new Uint8Array([1]) }] });
  assert.ok(bytes.length > 1000);
  assert.equal(avisos.length, 1);
});

test('PDF: un comprobante encriptado (como las facturas de ARCA) sale legible, no en blanco', async () => {
  const { PDFDocument, StandardFonts, decodePDFRawStream } = await import('@cantoo/pdf-lib');
  const factura = await PDFDocument.create();
  factura.addPage([595, 842]).drawText('FACTURA', { x: 50, y: 700, size: 20, font: await factura.embedFont(StandardFonts.Helvetica) });
  factura.encrypt({ userPassword: '', ownerPassword: 'otra', permissions: { modifying: false, copying: false } });
  const bytes = await factura.save({ useObjectStreams: false });
  await assert.rejects(PDFDocument.load(bytes), /encrypted/i);

  const reemb = reembolsables.map((r) => ({ ...r }));
  const c = certificar({ movimientos, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-05-01', hasta: '2030-05-31' });
  const s = guardar(c, 1, [], [], reemb);
  const d = documentoCertificado({ proyecto, certificado: s.certificados[0], certificados: s.certificados, items: s.items, tarifas });
  const sin = await PDFDocument.load((await pdfCertificado(d)).bytes);
  const res = await pdfCertificado(d, { comprobantes: [{ etiqueta: 'Prov 1 FC A 1-1', tipo: 'pdf', bytes }] });
  assert.deepEqual(res.avisos, []);
  const pdf = await PDFDocument.load(res.bytes);
  assert.equal(pdf.getPageCount(), sin.getPageCount() + 1);
  const contenido = pdf.getPages().at(-1).node.Contents();
  const texto = contenido.asArray().map((ref) => Buffer.from(decodePDFRawStream(pdf.context.lookup(ref)).decode()).toString('latin1')).join('\n');
  assert.ok(texto.includes(Buffer.from('FACTURA').toString('hex').toUpperCase()), 'el contenido de la factura tiene que poder leerse');
});

test('PDF: de una factura en tres copias va solo el original; una copia distinta no se saca', async () => {
  const { PDFDocument, StandardFonts, PDFOperator, PDFOperatorNames, PDFString, beginText, endText, setFontAndSize, moveText } = await import('@cantoo/pdf-lib');
  const armar = async (paginas) => {
    const f = await PDFDocument.create();
    const fuente = await f.embedFont(StandardFonts.Helvetica);
    for (const textos of paginas) {
      const pg = f.addPage([595, 842]);
      const nombre = pg.node.newFontDictionary('F1', fuente.ref);
      pg.pushOperators(beginText(), setFontAndSize(nombre, 12), moveText(50, 700), ...textos.map((t) => PDFOperator.of(PDFOperatorNames.ShowText, [PDFString.of(t)])), endText());
    }
    return f.save();
  };
  const reemb = reembolsables.map((r) => ({ ...r }));
  const c = certificar({ movimientos, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-05-01', hasta: '2030-05-31' });
  const s = guardar(c, 1, [], [], reemb);
  const d = documentoCertificado({ proyecto, certificado: s.certificados[0], certificados: s.certificados, items: s.items, tarifas });
  const hojas = async (paginas) => {
    const { bytes, avisos } = await pdfCertificado(d, { comprobantes: [{ etiqueta: 'x', tipo: 'pdf', bytes: await armar(paginas) }] });
    assert.deepEqual(avisos, []);
    return (await PDFDocument.load(bytes)).getPageCount() - 3;
  };
  assert.equal(await hojas([['ORIGINAL', 'Total 10'], ['DUPLICADO', 'Total 10'], ['TRIPLICADO', 'Total 10']]), 1);
  assert.equal(await hojas([['ORIGINAL', 'Total 10'], ['DUPLICADO', 'Total 99']]), 2);
  assert.equal(await hojas([['DUPLICADO', 'Total 10']]), 1);
  assert.equal(await hojas([['Total 10'], ['Total 10']]), 2);
});
