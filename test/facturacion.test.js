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
  assert.equal(x.aFacturar, 750);
  assert.equal(x.retencion, 250);
  assert.equal(x.neto, 500);
  assert.equal(x.enCurso, true);
  assert.equal(x.diasProyectados, 19);
  assert.equal(x.aFacturarProyectado, 2850);
});
