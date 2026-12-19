// Números inventados: repartija TM / Aequora y cashflow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aTrasladar, cashflow, claveDeCosto, repartija } from '../src/lib/calculo/repartija.js';

// 10 días Offshore de un local y 2 de Mob de un extranjero; neto 100/día, Aequora +50 Offshore / +20 Mob.
const fila = {
  clave: 'c1', desde: '2030-01-01', hasta: '2030-01-31',
  certificado: { id: 'c1', numero: 1, hes_total: 5000, cobro_estimado: '2030-03-04' },
  totales: { tarifados: 4600, reembolsables: 300, fee: 45, total: 4945 },
  economia: {
    costos: [
      { neto: 1000, aequora: 500, retencion: 0 },
      { neto: 200, aequora: 40, retencion: 80 },
    ],
    personas: [
      { persona_id: 'p1', nombre: 'Local', neto: 1000, retencion: 0 },
      { persona_id: 'p2', nombre: 'Exterior', neto: 200, retencion: 80 },
    ],
  },
};

test('sin costos: Aequora cobra neto + margen y TM le paga el neto al CM', () => {
  const r = repartija(fila);
  assert.equal(r.aequoraBruto, 1740);
  assert.equal(r.aPagarAequora, 540);
  assert.equal(r.margenTM, 5000 - 300 - 1200 - 540);
  assert.equal(r.margenTMConRetencion, r.margenTM - 80);
});

test('costos cruzados con recargo', () => {
  const costos = [
    { pagado_por: 'tm', a_cargo_de: 'aequora', importe_usd: 100, recargo_pct: 0.1 },
    { pagado_por: 'aequora', a_cargo_de: 'tm', importe_usd: 50, recargo_pct: 0 },
    { pagado_por: 'tm', a_cargo_de: 'tm', importe_usd: 30, recargo_pct: 0 },
  ];
  assert.equal(aTrasladar(costos[0]), 110);
  const r = repartija(fila, costos);
  assert.equal(r.aPagarAequora, 540 - 110 + 50);
  assert.equal(r.costosTM, 130);
  assert.equal(r.resultadoAequora, 480 - 50);
  assert.equal(r.margenTM, 5000 - 300 - 1200 - 480 - 130);
});

test('imputación por fecha y cashflow con saldo', () => {
  assert.equal(claveDeCosto({ fecha: '2030-01-15' }, [fila]), 'c1');
  assert.equal(claveDeCosto({ fecha: '2030-02-15', certificado_id: 'c1' }, [fila]), 'c1');
  const pagos = [{ certificado_id: 'c1', beneficiario: 'aequora', persona_id: null, importe_usd: 500, fecha_estimada: '2030-03-10' }];
  const m = cashflow({ filas: [fila], costos: [], reembolsables: [{ id: 'r', fecha: '2030-01-05', importe_usd: 300, proveedor: 'X', item: 'R1' }], pagos });
  assert.deepEqual(m.map((x) => x.fecha), ['2030-01-05', '2030-03-04', '2030-03-10', null, null, null]);
  assert.equal(m.find((x) => x.tipo === 'aequora').importe, -500);
  assert.equal(m.at(-1).saldo, 5000 - 300 - 500 - 1000 - 200 - 80);
});

test('reembolsable pagado por Aequora: se factura igual y TM se lo devuelve al costo', () => {
  const r0 = repartija(fila);
  const r = repartija(fila, [], [{ pagado_por: 'aequora', importe_usd: 100 }, { pagado_por: 'tm', importe_usd: 200 }]);
  assert.equal(r.reembolsablesAequora, 100);
  assert.equal(r.aPagarAequora, r0.aPagarAequora + 100);
  assert.equal(r.resultadoAequora, r0.resultadoAequora);
  assert.equal(r.margenTM, r0.margenTM);
});

test('resultado TM: las 5 líneas cierran', async () => {
  const { resultadoTM } = await import('../src/lib/calculo/resultados.js');
  const fila = {
    clave: 'a', desde: '2030-01-01', hasta: '2030-01-31', certificado: null,
    totales: { tarifados: 300, reembolsables: 100, fee: 15, total: 415 },
    economia: { costos: [{ persona_id: 'x', persona: 'X', categoria: 'extranjero', tipo: 'offshore', concepto: 'offshore', desde: '2030-01-01', dias: 1, tarifa: 300, importe: 300, neto: 100, aequora: 80, retencion: 40 }], personas: [] },
  };
  const tarifas = [{ concepto: 'offshore', categoria: 'local', tarifa: 200, vigente_desde: '2030-01-01' }];
  const { total } = resultadoTM([fila], tarifas, [], [], 50);
  assert.equal(total.ingresoTM, 20);   // 200 − (100 + 80)
  assert.equal(total.grossup, 100);    // 300 − 200
  assert.equal(total.grossupTM, 50);
  assert.equal(total.fee, 15);
  assert.equal(total.gastos, 0);
  assert.equal(total.compras, 0);
  assert.equal(total.resultado, 85);
});

test('caja: el Company Man que paga Aequora no sale de TM y se suma a la transferencia', async () => {
  const { movimientosCaja, totalesCaja, curvaDiaria } = await import('../src/lib/calculo/caja.js');
  const filas = [{ clave: 'a', certificado: { id: 'c1', numero: 1, cobro_fecha: '2030-02-10', total: 1000 }, totales: { total: 1000 } }];
  const mov = movimientosCaja({
    filas, cliente: 'X',
    companyMen: [{ persona_id: 'a', nombre: 'A', neto: 300 }, { persona_id: 'b', nombre: 'B', neto: 200 }],
    pagos: { a: { fecha: '2030-02-01', por: 'aequora' }, b: '2030-02-05' },
    aequora: { aTransferir: 100, fecha: null }, reembolsables: [], costos: [],
  });
  const t = totalesCaja(mov);
  assert.equal(t.cobrado, 1000);
  assert.equal(t.pagado, 200);      // solo B sale de TM
  assert.equal(t.aPagar, 400);      // transferencia 100 + 300 que pagó Aequora por A
  const curva = curvaDiaria(mov, '2030-02-01');
  assert.equal(curva.at(-1).saldo, 800);
  assert.equal(curva.length, 10);
});

test('resultado TM: el recargo de lo que TM compra para Aequora es ingreso, no gasto', async () => {
  const { resultadoTM } = await import('../src/lib/calculo/resultados.js');
  const fila = { clave: 'a', desde: '2030-01-01', hasta: '2030-01-31', certificado: null, totales: { tarifados: 0, reembolsables: 0, fee: 0, total: 0 }, economia: { costos: [], personas: [] } };
  const costos = [{ id: 'k', fecha: '2030-01-10', importe_usd: 100, pagado_por: 'tm', a_cargo_de: 'aequora', recargo_pct: 0.06 }];
  const { total } = resultadoTM([fila], [], costos, [], null);
  assert.equal(total.compras, 6);
  assert.equal(total.gastos, 0);
  assert.equal(total.resultado, 6);
});
