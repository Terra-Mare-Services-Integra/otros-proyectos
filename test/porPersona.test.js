// Nombres y números inventados: gastos agrupados por Company Man.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gastosPorPersona, personasDeGasto, personasEnTexto } from '../src/lib/calculo/porPersona.js';
import { round2 } from '../src/lib/calculo/fechas.js';

const personal = [
  { id: 'p1', nombre: 'Juan Pérez' },
  { id: 'p2', nombre: 'Juan Gómez' },
  { id: 'p3', nombre: 'María de la Fuente' },
];
const r = (item, importe_usd, personas, concepto = '') => ({ tipo: 'r', x: { item, importe_usd, personas, concepto } });
const c = (importe_usd, concepto) => ({ tipo: 'c', x: { importe_usd, concepto } });

test('la persona se deduce del concepto, sin acentos ni mayúsculas', () => {
  assert.deepEqual(personasEnTexto('Accidentes personales PEREZ', personal), ['p1']);
  assert.deepEqual(personasEnTexto('Seguro Maria', personal), ['p3']);
});

test('un nombre que comparten dos personas, uno ajeno o parte de otra palabra no asignan', () => {
  assert.deepEqual(personasEnTexto('Seguro Juan', personal), []);
  assert.deepEqual(personasEnTexto('Psicofísico Pedro', personal), []);
  assert.deepEqual(personasEnTexto('Hotel Perezoso de la costa', personal), []);
});

test('las personas marcadas mandan sobre el concepto', () => {
  assert.deepEqual(personasDeGasto({ personas: ['p2'], concepto: 'Pasaje Pérez' }, personal), { ids: ['p2'], deducida: false });
  assert.deepEqual(personasDeGasto({ personas: [], concepto: 'Pasaje Pérez' }, personal), { ids: ['p1'], deducida: true });
});

test('cada gasto cae en un solo grupo y los grupos suman el total', () => {
  const g = gastosPorPersona([
    r('R1', 100.1, ['p1']), r('R1', 50.2, ['p1']), r('R3', 70.35, ['p1', 'p2']), c(20, 'Seguro Gómez'), c(9.99, 'Psicofísico Pedro'),
  ], personal);
  const [p1, p2, p3] = g.personas;
  assert.equal(p1.usd, 150.3);
  assert.deepEqual(p1.columnas.R1, { cantidad: 2, usd: 150.3 });
  assert.equal(p2.columnas.interno.cantidad, 1);
  assert.equal(p1.columnasCompartidas.R3.cantidad, 1);
  assert.equal(p2.compartidos.length, 1);
  assert.equal(p3.usd, 0);
  assert.equal(g.compartidos.usd, 70.35);
  assert.equal(g.sinPersona.usd, 9.99);
  assert.equal(round2(p1.usd + p2.usd + p3.usd + g.compartidos.usd + g.sinPersona.usd), g.total.usd);
});
