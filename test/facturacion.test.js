// Números inventados: lo que cada Company Man factura a TM por mes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { facturacionPersonal } from '../src/lib/calculo/costos.js';

const parametros = [{ vigente_desde: '2030-01-01', neto_dia: 100, grossup_extranjero: 0.5 }];
const personal = [
  { id: 'l', nombre: 'Local', categoria: 'local', condicion_fiscal: 'RI' },
  { id: 'x', nombre: 'Exterior', categoria: 'extranjero', condicion_fiscal: 'exterior' },
];
const movimientos = [
  { persona_id: 'l', tipo: 'mob', desde: '2030-01-30', hasta: '2030-01-30' },
  { persona_id: 'l', tipo: 'offshore', desde: '2030-01-31', hasta: '2030-02-03' },
  { persona_id: 'x', tipo: 'offshore', desde: '2030-02-10', hasta: null },
];

test('parte por mes, gross-up del extranjero, IVA del RI y proyección del movimiento en curso', () => {
  const { filas, errores } = facturacionPersonal({ movimientos, personal, parametros, tope: '2030-02-14' });
  assert.deepEqual(errores, []);
  const f = (id, mes) => filas.find((x) => x.persona_id === id && x.mes === mes);
  assert.deepEqual(f('l', '2030-01').porTipo, { mob: 1, offshore: 1 });
  assert.equal(f('l', '2030-01').aFacturar, 200);
  assert.equal(f('l', '2030-01').iva, 42);
  assert.equal(f('l', '2030-02').dias, 3);
  const x = f('x', '2030-02');
  assert.equal(x.dias, 5);
  assert.equal(x.aFacturar, 500); // lo mismo que un local
  assert.equal(x.grossup, 250);   // costo adicional para TM
  assert.equal(x.neto, 500);
  assert.equal(x.enCurso, true);
  assert.equal(x.diasProyectados, 19);
  assert.equal(x.aFacturarProyectado, 1900);
});

test('tarifa del Company Man y de Aequora por concepto', async () => {
  const { tarifaCM, aequoraDia, costoLineas } = await import('../src/lib/calculo/costos.js');
  const par = { vigente_desde: '2030-01-01', neto_dia: 100, cm_mob_demob: 70, grossup_extranjero: 0.5, aequora_dia_offshore: 180, aequora_dia_mob_demob: 130, aequora_offshore: 999 };
  assert.equal(tarifaCM(par, 'offshore'), 100);
  assert.equal(tarifaCM(par, 'demob'), 70);
  assert.equal(tarifaCM(par, 'overlap'), 100); // sin dato: la de Offshore
  assert.equal(aequoraDia(par, 'mob'), 130);
  const { costos } = costoLineas([{ dias: 2, tipo: 'mob', categoria: 'extranjero', desde: '2030-01-05' }], [par]);
  assert.equal(costos[0].neto, 140);
  assert.equal(costos[0].retencion, 70);
  assert.equal(costos[0].aequora, 120); // 2 × (130 − 70)
});

test('tarifa propia de un Company Man', async () => {
  const { parametrosVigentes, tarifaCM } = await import('../src/lib/calculo/costos.js');
  const pars = [
    { vigente_desde: '2030-01-01', neto_dia: 100, cm_mob_demob: 70, aequora_dia_offshore: 180 },
    { vigente_desde: '2030-02-01', persona_id: 'x', neto_dia: 120, cm_mob_demob: null },
  ];
  assert.equal(tarifaCM(parametrosVigentes(pars, '2030-01-15', 'x'), 'offshore'), 100); // antes de su vigencia
  const px = parametrosVigentes(pars, '2030-02-10', 'x');
  assert.equal(tarifaCM(px, 'offshore'), 120);
  assert.equal(tarifaCM(px, 'mob'), 120);         // vacío en la propia: su Offshore
  assert.equal(px.aequora_dia_offshore, 180);     // Aequora siempre de la general
  assert.equal(tarifaCM(parametrosVigentes(pars, '2030-02-10', 'y'), 'offshore'), 100);
  assert.equal(tarifaCM(parametrosVigentes(pars, '2030-02-10'), 'offshore'), 100);
});
