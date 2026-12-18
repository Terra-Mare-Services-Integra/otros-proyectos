// Números inventados: no coinciden con valores reales de ningún proyecto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { round2, diasEntre } from '../src/lib/calculo/fechas.js';
import { recortar, tramosDelPeriodo, validarMovimiento, diasSinCertificar, filasCalendario, periodosDePersona } from '../src/lib/calculo/dias.js';
import { tcParaFecha, tcFactura, parsearCsvBna } from '../src/lib/calculo/tc.js';
import { convertir, totalesReembolsables, claveComprobante, buscarDuplicado } from '../src/lib/calculo/reembolsables.js';
import { certificar, conceptoDe, control, lineasTarifadas, rolRelevo } from '../src/lib/calculo/certificacion.js';
import { economia, costoLineas } from '../src/lib/calculo/costos.js';
import { controlHes, fechaDeCobro, proximoDiaDePago, asuntoMail, partirFactura } from '../src/lib/calculo/seguimiento.js';

const X = 'px', Y = 'py';
const personal = [
  { id: X, nombre: 'Persona X', categoria: 'extranjero', condicion_fiscal: 'exterior' },
  { id: Y, nombre: 'Persona Y', categoria: 'local', condicion_fiscal: 'RI' },
];
const T = (orden, concepto, categoria, tarifa, extra = {}) => ({ concepto, categoria, tarifa, orden, etiqueta: `${concepto} ${categoria}`, vigente_desde: '2030-01-01', ...extra });
const tarifas = [
  T(1, 'offshore', 'extranjero', 300), T(2, 'offshore', 'local', 200), T(3, 'mob_demob', 'local', 110),
  T(4, 'mob_demob', 'extranjero', 150), T(5, 'overlap', 'extranjero', 300), T(6, 'overlap', 'local', 200),
  T(7, 'standby', 'local', null, { siempre_visible: false }),
];
const movs = [
  { id: 'm1', persona_id: X, tipo: 'mob', desde: '2030-03-02', hasta: '2030-03-02' },
  { id: 'm2', persona_id: X, tipo: 'offshore', desde: '2030-03-04', hasta: '2030-03-20' },
  { id: 'm3', persona_id: X, tipo: 'overlap', desde: '2030-03-21', hasta: '2030-03-21' },
  { id: 'm4', persona_id: X, tipo: 'demob', desde: '2030-03-22', hasta: '2030-03-22' },
  { id: 'm5', persona_id: Y, tipo: 'mob', desde: '2030-03-20', hasta: '2030-03-20' },
  { id: 'm6', persona_id: Y, tipo: 'overlap', desde: '2030-03-21', hasta: '2030-03-21' },
  { id: 'm7', persona_id: Y, tipo: 'offshore', desde: '2030-03-22', hasta: null },
];
const serie = [
  { fecha: '2030-03-01', valor: 1000 }, { fecha: '2030-03-04', valor: 1010 }, { fecha: '2030-03-05', valor: '1012.5' },
  { fecha: '2030-03-08', valor: 1020 },
];

test('redondeo como ROUND de Excel', () => {
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(-1.005), -1.01);
  assert.equal(round2(0.1 + 0.2), 0.3);
});

test('días = hasta − desde + 1', () => {
  assert.equal(diasEntre('2030-03-04', '2030-03-20'), 17);
  assert.equal(diasEntre('2030-02-27', '2030-03-02'), 4);
});

test('corte al cierre: el movimiento que cruza se parte y uno en curso llega hasta el cierre', () => {
  const cruza = { persona_id: X, tipo: 'offshore', desde: '2030-03-25', hasta: '2030-04-06' };
  assert.deepEqual(recortar(cruza, '2030-03-01', '2030-03-31'), { ...cruza, desde: '2030-03-25', hasta: '2030-03-31', dias: 7 });
  assert.deepEqual(recortar(cruza, '2030-04-01', '2030-04-30'), { ...cruza, desde: '2030-04-01', hasta: '2030-04-06', dias: 6 });
  assert.equal(recortar(cruza, '2030-05-01', '2030-05-31'), null);
  const t = tramosDelPeriodo(movs, '2030-04-01', '2030-04-10');
  assert.deepEqual(t.map((x) => [x.id, x.desde, x.hasta, x.dias]), [['m7', '2030-04-01', '2030-04-10', 10]]);
});

test('validaciones: fechas incoherentes y superposición de una misma persona', () => {
  assert.match(validarMovimiento({ persona_id: X, tipo: 'offshore', desde: '2030-03-10', hasta: '2030-03-09' }, movs)[0], /anterior/);
  assert.match(validarMovimiento({ persona_id: X, tipo: 'demob', desde: '2030-03-20', hasta: '2030-03-20' }, movs)[0], /superpone/);
  assert.match(validarMovimiento({ persona_id: Y, tipo: 'standby', desde: '2030-05-01', hasta: '2030-05-01' }, movs)[0], /superpone/);
  assert.deepEqual(validarMovimiento({ persona_id: X, tipo: 'standby', desde: '2030-03-03', hasta: '2030-03-03' }, movs), []);
  assert.deepEqual(validarMovimiento({ ...movs[1] }, movs), [], 'editar un movimiento no choca consigo mismo');
  assert.match(validarMovimiento({ persona_id: X, tipo: 'mob', desde: '2030-06-01', certifica_como: 'offshore' }, movs)[0], /Overlap/);
});

test('días sin certificar dentro del período a bordo', () => {
  assert.deepEqual(diasSinCertificar(movs, X, '2030-04-30'), ['2030-03-03']);
  assert.deepEqual(diasSinCertificar(movs, Y, '2030-04-30'), []);
  assert.deepEqual(periodosDePersona(movs, Y, '2030-04-05'), [{ desde: '2030-03-20', hasta: '2030-04-05' }]);
  // entre dos embarques (después del demob y antes del próximo mob) no hay días sin certificar
  const dos = [...movs, { id: 'm9', persona_id: X, tipo: 'mob', desde: '2030-04-10', hasta: '2030-04-10' }];
  assert.deepEqual(diasSinCertificar(dos, X, '2030-04-10'), ['2030-03-03']);
});

test('grilla del calendario: letras, sin certificar y conteo', () => {
  const [fx, fy] = filasCalendario({ movimientos: movs, personal, desde: '2030-03-01', hasta: '2030-03-05', tope: '2030-03-31' });
  assert.deepEqual(fx.celdas.map((c) => c.letra), ['', 'V', '·', 'E', 'E']);
  assert.equal(fx.dias, 3);
  assert.equal(fx.sinCertificar, 1);
  assert.equal(fy.dias, 0);
  const [, y2] = filasCalendario({ movimientos: movs, personal, desde: '2030-03-30', hasta: '2030-04-02', tope: '2030-03-31' });
  assert.deepEqual(y2.celdas.map((c) => c.letra), ['E', 'E', '', ''], 'en curso: después de hoy no se pinta');
});

test('TC: día hábil, fin de semana (último hábil anterior) y provisorio', () => {
  assert.deepEqual(tcParaFecha(serie, '2030-03-04'), { valor: 1010, fecha: '2030-03-04', provisorio: false });
  assert.deepEqual(tcParaFecha(serie, '2030-03-03'), { valor: 1000, fecha: '2030-03-01', provisorio: false });
  assert.deepEqual(tcParaFecha(serie, '2030-03-09'), { valor: 1020, fecha: '2030-03-08', provisorio: true });
  assert.equal(tcParaFecha(serie, '2030-02-01'), null);
  assert.deepEqual(tcFactura(serie, '2030-03-05'), { valor: 1010, fecha: '2030-03-04' });
});

test('CSV del BNA', () => {
  const csv = '\uFEFFMoneda;Fecha cotizacion;Compra;Venta;\r\nDolar U.S.A;4/3/2030;990,00;1.010,00;\r\nDolar U.S.A;1/3/2030;980,5;1000;\r\nEuro;1/3/2030;1,0;2,0;\r\n';
  assert.deepEqual(parsearCsvBna(csv), [
    { fecha: '2030-03-01', compra: 980.5, venta: 1000 },
    { fecha: '2030-03-04', compra: 990, venta: 1010 },
  ]);
});

test('reembolsables: ROUND(neto/tc, 2) por comprobante y fee sobre el total', () => {
  const a = { fecha: '2030-03-03', neto_ars: 123456.78 };
  assert.deepEqual(convertir(a, serie), { tc: 1000, tc_fecha: '2030-03-01', importe_usd: 123.46, provisorio: false });
  assert.deepEqual(convertir({ ...a, tc_manual: true, tc: 1234 }, serie).importe_usd, 100.05);
  const lista = [{ neto_ars: 1, importe_usd: 10.01 }, { neto_ars: 1, importe_usd: 20.02 }, { neto_ars: 1, importe_usd: 3.33 }];
  assert.deepEqual(totalesReembolsables(lista, 0.15), { netoArs: 3, usd: 33.36, fee: 5, total: 38.36 });
});

test('duplicados: mismo proveedor y número aunque cambie el formato; mismo número con otro nombre avisa', () => {
  const lista = [{ id: 'r1', proveedor: 'Hotel Ñandú S.R.L.', tipo_comprobante: 'FC A', numero: '0003-00000123' }];
  assert.equal(claveComprobante(lista[0]), 'hotelnandusrl|FCA|3-123');
  assert.equal(buscarDuplicado(lista, { proveedor: 'HOTEL ÑANDU SRL', tipo_comprobante: 'Fc a', numero: '00003-123' }).exacto?.id, 'r1');
  const otro = buscarDuplicado(lista, { proveedor: 'Hotel Nandu', tipo_comprobante: 'FC A', numero: '3-123' });
  assert.equal(otro.exacto, null);
  assert.equal(otro.mismoNumero?.id, 'r1');
  assert.deepEqual(buscarDuplicado(lista, { proveedor: 'Hotel Ñandú S.R.L.', tipo_comprobante: 'FC A', numero: '0003-00000124' }), { exacto: null, mismoNumero: null });
  assert.equal(buscarDuplicado(lista, { ...lista[0] }).exacto, null, 'editar no choca consigo mismo');
  assert.equal(claveComprobante({ proveedor: 'X', proveedor_cuit: '30-12345678-9', tipo_comprobante: 'FC B', numero: '1-2' }), '30123456789|FCB|1-2');
});

test('conceptos: Mob y Demob comparten tarifa; el overlap del saliente puede ir como offshore', () => {
  assert.equal(conceptoDe({ tipo: 'demob' }), 'mob_demob');
  assert.equal(conceptoDe({ tipo: 'overlap' }), 'overlap');
  assert.equal(conceptoDe({ tipo: 'overlap', certifica_como: 'offshore' }), 'offshore');
  assert.equal(rolRelevo(movs, movs[2]), 'saliente');
  assert.equal(rolRelevo(movs, movs[5]), 'entrante');
});

test('certificado de marzo: tarifados, reembolsables, fee y control 0', () => {
  const reemb = [
    { id: 'a', fecha: '2030-03-05', neto_ars: 101250, importe_usd: 100, numero: '1-1' },
    { id: 'b', fecha: '2030-02-20', neto_ars: 50000, importe_usd: 50, numero: '1-2' },
    { id: 'c', fecha: '2030-04-02', neto_ars: 1, importe_usd: 1, numero: '1-3' },
    { id: 'd', fecha: '2030-03-06', neto_ars: 1, importe_usd: 1, numero: '1-4', certificado_id: 'otro' },
  ];
  const c = certificar({ movimientos: movs, personal, tarifas, reembolsables: reemb, feePct: 0.1, desde: '2030-03-01', hasta: '2030-03-31' });
  assert.deepEqual(c.errores, []);
  // X: mob 1×150, offshore 17×300, overlap 1×300, demob 1×150 · Y: mob 1×110, overlap 1×200, offshore 10×200
  assert.equal(c.totales.tarifados, 150 + 5100 + 300 + 150 + 110 + 200 + 2000);
  assert.deepEqual(c.reembolsables.map((r) => [r.id, r.atrasado]), [['b', true], ['a', false]]);
  assert.deepEqual([c.totales.reembolsables, c.totales.fee, c.totales.total], [150, 15, 8010 + 165]);
  assert.equal(c.resumen.find((f) => f.concepto === 'mob_demob' && f.categoria === 'extranjero').actual, 2);
  assert.equal(c.resumen.some((f) => f.concepto === 'standby'), false, 'standby sin días no aparece');
  assert.equal(control(c), 0);
  assert.deepEqual(c.lineas.map((l) => l.persona), ['Persona X', 'Persona X', 'Persona X', 'Persona X', 'Persona Y', 'Persona Y', 'Persona Y']);
});

test('certificado siguiente: Anterior / Actual / Acumulado', () => {
  const marzo = certificar({ movimientos: movs, personal, tarifas, reembolsables: [], feePct: 0.1, desde: '2030-03-01', hasta: '2030-03-31' });
  const anteriores = { detalle: marzo.lineas.map((l) => ({ ...l, cantidad: l.dias })), reembolsablesConFee: 165 };
  const abril = certificar({ movimientos: movs, personal, tarifas, reembolsables: [], feePct: 0.1, desde: '2030-04-01', hasta: '2030-04-30', anteriores });
  const off = abril.resumen.find((f) => f.concepto === 'offshore' && f.categoria === 'local');
  assert.deepEqual([off.anterior, off.actual, off.acumulado, off.importeAcumulado], [10, 30, 40, 8000]);
  assert.deepEqual(abril.filaReembolsables, { anterior: 165, actual: 0, acumulado: 165 });
});

test('standby con tarifa manual, cambio de tarifa a mitad del período y falta de tarifa', () => {
  const t2 = [...tarifas, T(2, 'offshore', 'local', 220, { vigente_desde: '2030-04-15' })];
  const m = [
    { id: 's', persona_id: Y, tipo: 'standby', desde: '2030-03-18', hasta: '2030-03-19', tarifa_manual: 90 },
    { id: 'o', persona_id: Y, tipo: 'offshore', desde: '2030-04-10', hasta: '2030-04-20' },
    { id: 'z', persona_id: X, tipo: 'standby', desde: '2030-04-01', hasta: '2030-04-01' },
  ];
  const { lineas, errores } = lineasTarifadas({ movimientos: m, personal, tarifas: t2, desde: '2030-03-01', hasta: '2030-04-30' });
  assert.deepEqual(lineas.filter((l) => l.persona_id === Y).map((l) => [l.desde, l.hasta, l.dias, l.tarifa, l.importe]), [
    ['2030-03-18', '2030-03-19', 2, 90, 180],
    ['2030-04-10', '2030-04-14', 5, 200, 1000],
    ['2030-04-15', '2030-04-20', 6, 220, 1320],
  ]);
  assert.equal(errores.length, 1);
  assert.match(errores[0], /no hay tarifa vigente de standby/);
});

test('costo: local neto, extranjero con gross-up y retención, Aequora por tipo y margen', () => {
  const params = [{ vigente_desde: '2030-01-01', neto_dia: 100, grossup_extranjero: 0.5, aequora_offshore: 40, aequora_overlap: 40, aequora_mob_demob: 10, aequora_standby: 0 }];
  const c = certificar({ movimientos: movs, personal, tarifas, reembolsables: [{ fecha: '2030-03-05', neto_ars: 1, importe_usd: 100, numero: '1' }], feePct: 0.1, desde: '2030-03-01', hasta: '2030-03-31' });
  const e = economia(c, params, personal);
  const x = e.personas.find((p) => p.persona_id === X);
  const y = e.personas.find((p) => p.persona_id === Y);
  assert.deepEqual([x.dias, x.neto, x.aFacturar, x.retencion, x.iva], [20, 2000, 3000, 1000, 0]);
  assert.deepEqual([y.dias, y.neto, y.aFacturar, y.retencion, y.iva], [12, 1200, 1200, 0, 252]);
  // Aequora: X 18×40 + 2×10 · Y 11×40 + 1×10
  assert.equal(e.aequora.aFacturar, 740 + 450);
  assert.equal(e.margen, 8010 + 10 - 4200 - 1190);
  assert.match(costoLineas([{ desde: '2029-01-01', dias: 1, categoria: 'local', tipo: 'offshore' }], params).errores[0], /parámetros/);
});

test('HES distinta del certificado: avisar y facturar por la HES', () => {
  assert.deepEqual(controlHes(1000, 1000.3), { diferencia: 0.3, aFacturar: 1000.3, avisar: true });
  assert.deepEqual(controlHes(1000, 1000), { diferencia: 0, aFacturar: 1000, avisar: false });
  assert.deepEqual(controlHes(1000, null), { diferencia: null, aFacturar: 1000, avisar: false });
});

test('vencimiento: recepción + 30 corridos, corrido al lunes o jueves', () => {
  assert.deepEqual(fechaDeCobro('2030-01-01'), { vencimiento: '2030-01-31', cobro: '2030-01-31' }); // jueves
  assert.deepEqual(fechaDeCobro('2030-01-02'), { vencimiento: '2030-02-01', cobro: '2030-02-04' }); // viernes → lunes
  assert.equal(proximoDiaDePago('2030-02-05'), '2030-02-07'); // martes → jueves
  assert.equal(proximoDiaDePago('2030-02-04'), '2030-02-04'); // lunes
});

test('asunto del mail de la factura', () => {
  assert.deepEqual(partirFactura('A 3-27'), { letra: 'A', pv: '00003', numero: '00000027' });
  assert.equal(asuntoMail({ emisor: 'EMPRESA S.A.', cuit: '30-00000000-0', factura: 'A 00012-00000345', pedido: '999' }), 'EMPRESA S.A. – 30-00000000-0 – FC 00012A00000345 – 999');
});
