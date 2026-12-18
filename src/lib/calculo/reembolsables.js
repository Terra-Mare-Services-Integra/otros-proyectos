// Reembolsables: conversión a USD, fee y detección de comprobantes duplicados.
import { round2, sumar } from './fechas.js';
import { tcParaFecha } from './tc.js';

export const ITEMS = { R1: 'Pasajes', R2: 'Alojamiento', R3: 'Alimentación / transporte local' };

/**
 * Convierte un comprobante en ARS a USD: ROUND(neto_ars / tc, 2), con el TC BNA divisa vendedor de su fecha
 * (o del último día hábil anterior). Si el TC se cargó a mano (tc_manual), se respeta.
 */
export function convertir(r, serie) {
  const neto = Number(r?.neto_ars);
  if (!r?.fecha || !Number.isFinite(neto)) return { tc: null, tc_fecha: null, importe_usd: null, provisorio: true };
  if (r.tc_manual && Number(r.tc) > 0) {
    return { tc: Number(r.tc), tc_fecha: r.tc_fecha ?? r.fecha, importe_usd: round2(neto / Number(r.tc)), provisorio: false };
  }
  const tc = tcParaFecha(serie, r.fecha);
  if (!tc) return { tc: null, tc_fecha: null, importe_usd: null, provisorio: true };
  return { tc: tc.valor, tc_fecha: tc.fecha, importe_usd: round2(neto / tc.valor), provisorio: tc.provisorio };
}

/** Totales de reembolsables en USD: netos, fee = ROUND(total × fee%, 2) y total + fee. */
export function totalesReembolsables(lista, feePct) {
  const netoArs = sumar(lista ?? [], (r) => r.neto_ars);
  const usd = sumar(lista ?? [], (r) => r.importe_usd);
  const fee = round2(usd * Number(feePct ?? 0));
  return { netoArs, usd, fee, total: round2(usd + fee) };
}

// ─── Duplicados ──────────────────────────────────────────────────────────────
// Misma regla que public.op_clave_comprobante() en la migración.

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function normalizarProveedor(proveedor, cuit) {
  const d = String(cuit ?? '').replace(/\D/g, '');
  if (d.length === 11) return d;
  return sinAcentos(proveedor).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** "00001-00000104" → { pv: 1, nro: 104 }. Sin guion, todo es número y pv = 0. */
export function partirNumero(numero) {
  const partes = String(numero ?? '').replace(/[^0-9-]/g, '').split('-');
  const n = (s) => (s ? Number(s) : 0);
  return partes.length >= 2 ? { pv: n(partes[0]), nro: n(partes.at(-1)) } : { pv: 0, nro: n(partes[0]) };
}

export function claveComprobante({ proveedor, proveedor_cuit, tipo_comprobante, numero }) {
  const { pv, nro } = partirNumero(numero);
  const tipo = String(tipo_comprobante ?? '').replace(/[^a-zA-Z]/g, '').toUpperCase();
  return `${normalizarProveedor(proveedor, proveedor_cuit)}|${tipo}|${pv}-${nro}`;
}

/**
 * Busca el comprobante en la lista. `exacto` = mismo proveedor, tipo y número (la base lo rechaza);
 * `mismoNumero` = mismo tipo y número con otro nombre de proveedor (posible duplicado: avisar).
 */
export function buscarDuplicado(lista, nuevo) {
  const clave = claveComprobante(nuevo);
  const [, tipo, num] = clave.split('|');
  const otros = (lista ?? []).filter((r) => r.id !== nuevo.id);
  const exacto = otros.find((r) => claveComprobante(r) === clave) ?? null;
  const mismoNumero = exacto ? null : otros.find((r) => {
    const [, t, n] = claveComprobante(r).split('|');
    return t === tipo && n === num;
  }) ?? null;
  return { exacto, mismoNumero };
}
