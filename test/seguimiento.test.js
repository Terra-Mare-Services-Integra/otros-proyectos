// Números inventados: seguimiento después de presentar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alertasSeguimiento, datosFactura, estadoSegun, mailFactura } from '../src/lib/calculo/seguimiento.js';

const proyecto = { nombre: 'Servicio X', cliente: 'Cliente SA', cliente_cuit: '30-00000000-1', contrato_nro: 'C-1', pedido_nro: 'P-9', datos: { emisor: 'Emisor SA', emisor_cuit: '30-00000000-2', mail_facturas: 'facturas@cliente.test', clausula_factura: 'Cláusula de prueba', firmante: 'Firmante' } };
const base = { numero: 4, desde: '2030-04-01', hasta: '2030-04-30', estado: 'presentado', total: 2000 };

test('estado según lo cargado', () => {
  assert.equal(estadoSegun({ ...base, estado: 'borrador', hes_nro: '1' }), 'borrador');
  assert.equal(estadoSegun(base), 'presentado');
  assert.equal(estadoSegun({ ...base, hes_nro: '77' }), 'hes_recibida');
  assert.equal(estadoSegun({ ...base, hes_nro: '77', factura_nro: 'A 1-2' }), 'facturado');
  assert.equal(estadoSegun({ ...base, factura_nro: 'A 1-2', cobro_fecha: '2030-06-01' }), 'cobrado');
});

test('factura por el total de la HES, IVA 21 % y pesos al TC', () => {
  const f = datosFactura({ proyecto, certificado: { ...base, hes_nro: '77', hes_total: 2000.4 }, tc: { valor: 1000, fecha: '2030-05-02' } });
  assert.equal(f.neto, 2000.4);
  assert.equal(f.iva, 420.08);
  assert.equal(f.total, 2420.48);
  assert.deepEqual(f.ars, { neto: 2000400, iva: 420080, total: 2420480 });
  assert.equal(f.cancelaMismaMoneda, 'No');
  assert.match(f.observaciones, /Contrato N° C-1 · Pedido N° P-9 · HES N° 77 · Período del servicio: 01\/04\/2030 al 30\/04\/2030 · Cláusula de prueba/);
  assert.equal(datosFactura({ proyecto, certificado: base, tc: null }).neto, 2000);
});

test('mail de envío', () => {
  const m = mailFactura({ proyecto, certificado: { ...base, hes_nro: '77', hes_total: 2000.4, factura_nro: 'A 12-345', factura_fecha: '2030-05-03' } });
  assert.equal(m.para, 'facturas@cliente.test');
  assert.equal(m.asunto, 'EMISOR SA – 30-00000000-2 – FC 00012A00000345 – P-9');
  assert.match(m.cuerpo, /factura A 00012-00000345 del 03\/05\/2030/);
  assert.match(m.cuerpo, /USD 2\.000,40 \+ IVA/);
  assert.match(m.cuerpo, /Firmante\nEmisor SA$/);
});

test('alertas', () => {
  const c = { ...base, hes_total: 2000.4, factura_nro: 'A 1-2', factura_fecha: '2030-05-03' };
  const a = alertasSeguimiento(c, '2030-05-10');
  assert.equal(a.length, 3); // HES distinta, sin enviar en 48 h, sin recepción
  assert.deepEqual(alertasSeguimiento({ ...c, hes_total: 2000, factura_recepcion: '2030-05-04', cobro_estimado: '2030-06-06' }, '2030-05-10'), []);
  assert.ok(alertasSeguimiento({ ...c, hes_total: 2000, factura_recepcion: '2030-05-04', cobro_estimado: '2030-06-06' }, '2030-06-07')[0].startsWith('Cobro atrasado'));
  assert.deepEqual(alertasSeguimiento({ ...base, estado: 'borrador', hes_total: 1 }, '2030-05-10'), []);
});
