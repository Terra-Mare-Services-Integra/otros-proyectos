// Repartija interna entre Terra Mare y Aequora, y cashflow. Nunca va al cliente.
//
// Aequora cobra por día de cada Company Man: neto del CM + su margen por tipo de día (parámetros de pago;
// ej. 700 + 600 = 1.300 Offshore/Overlap y 700 + 200 = 900 Mob/Demob). TM le paga el neto directo al Company Man
// por cuenta de Aequora, así que a Aequora le transfiere la diferencia. Los reembolsables y el fee son de TM.
// El grossing up de los extranjeros (retención del exterior) va aparte: todavía no se define quién lo absorbe.
import { round2, sumar } from './fechas.js';

export const EMPRESAS = { tm: 'Terra Mare', aequora: 'Aequora' };

/** Importe que se traslada a la otra empresa: costo × (1 + recargo). */
export const aTrasladar = (c) => round2(Number(c.importe_usd) * (1 + Number(c.recargo_pct ?? 0)));

/** Certificado (fila) al que se imputa un costo: el elegido, o el que contiene su fecha, o "en curso". */
export function claveDeCosto(costo, filas) {
  if (costo.certificado_id && filas.some((f) => f.clave === costo.certificado_id)) return costo.certificado_id;
  const f = filas.find((x) => x.certificado && x.desde <= costo.fecha && costo.fecha <= x.hasta);
  if (f) return f.clave;
  const enCurso = filas.find((x) => !x.certificado);
  if (enCurso) return enCurso.clave;
  // Posterior al último certificado y sin días en curso: al último.
  return [...filas].reverse().find((x) => x.certificado)?.clave ?? null;
}

/**
 * Repartija de un certificado (o del período en curso).
 * `fila` viene de filasResumen (con economia calculada); `costos` son los op_costos imputados a esa fila;
 * `reembolsables` son los comprobantes de la fila (para saber cuáles pagó Aequora: TM se los devuelve al costo).
 */
export function repartija(fila, costos = [], reembolsablesFila = []) {
  const lineas = fila.economia?.costos ?? [];
  const facturado = round2(Number(fila.certificado?.hes_total ?? fila.totales.total));
  const reembolsables = round2(Number(fila.totales.reembolsables));
  const reembolsablesAequora = sumar(reembolsablesFila.filter((x) => x.pagado_por === 'aequora'), (x) => x.importe_usd);
  const reembolsablesTM = round2(reembolsables - reembolsablesAequora);
  const aequoraBruto = sumar(lineas, (l) => Number(l.neto) + Number(l.aequora));
  const pagoCM = sumar(lineas, (l) => l.neto);
  const retencion = sumar(lineas, (l) => l.retencion);
  const cruce = (paga, cargo) => costos.filter((c) => c.pagado_por === paga && c.a_cargo_de === cargo);
  const cargoAequora = sumar(cruce('tm', 'aequora'), aTrasladar);   // TM pagó algo de Aequora: se le descuenta
  const aFavorAequora = sumar(cruce('aequora', 'tm'), aTrasladar);  // Aequora pagó algo de TM: se le suma
  const costosTM = sumar(costos.filter((c) => c.pagado_por === 'tm'), (c) => c.importe_usd);
  const costosAequora = sumar(costos.filter((c) => c.pagado_por === 'aequora'), (c) => c.importe_usd);
  const aPagarAequora = round2(aequoraBruto - pagoCM - cargoAequora + aFavorAequora + reembolsablesAequora);
  const margenTM = round2(facturado - reembolsablesTM - pagoCM - aPagarAequora - costosTM);
  return {
    facturado, reembolsables, reembolsablesTM, reembolsablesAequora, aequoraBruto, pagoCM, retencion, cargoAequora, aFavorAequora, costosTM, costosAequora,
    aPagarAequora,
    margenTM,
    margenTMConRetencion: round2(margenTM - retencion),
    resultadoAequora: round2(aPagarAequora - costosAequora - reembolsablesAequora),
    personas: fila.economia?.personas ?? [],
  };
}

const pagoDe = (pagos, certId, beneficiario, personaId = null) =>
  (pagos ?? []).find((p) => p.certificado_id === certId && p.beneficiario === beneficiario && (p.persona_id ?? null) === personaId) ?? null;

/**
 * Movimientos de caja de TM en USD sin IVA, ordenados por fecha (los que no tienen fecha, al final), con saldo.
 * Entradas: cobro de cada certificado. Salidas: reembolsables y costos pagados por TM (en su fecha),
 * pago neto a cada Company Man, retención del exterior y pago a Aequora (fecha y monto editables en op_pagos).
 */
export function cashflow({ filas, costos, reembolsables, pagos, cliente = 'del cliente' }) {
  const mov = [];
  const imputados = new Map(filas.map((f) => [f.clave, []]));
  for (const c of costos ?? []) imputados.get(claveDeCosto(c, filas))?.push(c);

  for (const f of filas) {
    const r = repartija(f, imputados.get(f.clave) ?? [], reembolsablesDeFila(f, reembolsables));
    const cert = f.certificado;
    const ref = cert ? `Cert. N.º ${cert.numero}` : 'En curso';
    if (cert) {
      mov.push({ clave: `cobro-${cert.id}`, fecha: cert.cobro_fecha ?? cert.cobro_estimado ?? null, real: !!cert.cobro_fecha, tipo: 'cobro', ref, concepto: `Cobro ${cliente}`, importe: r.facturado });
    }
    const salida = (beneficiario, personaId, concepto, calculado) => {
      if (!calculado) return;
      const p = cert ? pagoDe(pagos, cert.id, beneficiario, personaId) : null;
      const importe = p?.importe_usd != null ? Number(p.importe_usd) : calculado;
      mov.push({
        clave: `${beneficiario}-${personaId ?? 'aq'}-${f.clave}`, fecha: p?.fecha_pago ?? p?.fecha_estimada ?? null, real: !!p?.fecha_pago,
        tipo: beneficiario, ref, concepto, importe: -importe, calculado: -calculado, pago: p, certificado: cert, persona_id: personaId,
      });
    };
    for (const p of r.personas) {
      salida('persona', p.persona_id, `Pago neto a ${p.nombre}`, p.neto);
      if (p.retencion) salida('retencion', p.persona_id, `Retención exterior de ${p.nombre} (grossing up)`, p.retencion);
    }
    salida('aequora', null, 'Pago a Aequora', r.aPagarAequora);
  }
  for (const x of reembolsables ?? []) {
    if (x.importe_usd == null || x.pagado_por === 'aequora') continue;
    mov.push({ clave: `r-${x.id}`, fecha: x.fecha, real: true, tipo: 'reembolsable', ref: x.item, concepto: `${x.proveedor}${x.concepto ? ` · ${x.concepto}` : ''}`, importe: -Number(x.importe_usd) });
  }
  for (const c of costos ?? []) {
    if (c.pagado_por !== 'tm') continue;
    mov.push({ clave: `c-${c.id}`, fecha: c.fecha, real: true, tipo: 'costo', ref: c.a_cargo_de === 'aequora' ? 'a cargo de Aequora' : 'costo TM', concepto: `${c.concepto}${c.proveedor ? ` · ${c.proveedor}` : ''}`, importe: -Number(c.importe_usd) });
  }
  // Sin fecha al final, en el orden de los certificados (sort estable).
  mov.sort((a, b) => (a.fecha == null) - (b.fecha == null) || (a.fecha && b.fecha ? a.fecha.localeCompare(b.fecha) || b.importe - a.importe : 0));
  let saldo = 0;
  return mov.map((m) => { saldo = round2(saldo + m.importe); return { ...m, saldo }; });
}

/** Comprobantes reembolsables de una fila: los vinculados al certificado o, en curso, los que entrarían. */
export const reembolsablesDeFila = (fila, reembolsables) =>
  (fila.certificado ? (reembolsables ?? []).filter((x) => x.certificado_id === fila.certificado.id) : (fila.reembolsables ?? []));

/** Repartija de todas las filas con sus costos imputados. */
export function repartijas(filas, costos, reembolsables = []) {
  const imputados = new Map(filas.map((f) => [f.clave, []]));
  for (const c of costos ?? []) imputados.get(claveDeCosto(c, filas))?.push(c);
  return filas.map((f) => ({ fila: f, costos: imputados.get(f.clave) ?? [], ...repartija(f, imputados.get(f.clave) ?? [], reembolsablesDeFila(f, reembolsables)) }));
}
