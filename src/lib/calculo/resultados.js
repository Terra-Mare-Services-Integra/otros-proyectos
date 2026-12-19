// Apertura de lo certificado por persona y concepto, y cuadros de resultados de Aequora y de TM.
import { tarifaVigente } from './certificacion.js';
import { round2, sumar } from './fechas.js';
import { aTrasladar, repartijas } from './repartija.js';

export const CONCEPTO_NOMBRE = { offshore: 'Offshore', overlap: 'Overlap', mob_demob: 'Mob / Demob', standby: 'Standby' };
const ORDEN = ['mob_demob', 'offshore', 'overlap', 'standby'];
const claveConcepto = (l) => {
  const t = l.tipo ?? l.concepto;
  return t === 'mob' || t === 'demob' ? 'mob_demob' : t;
};

/**
 * Una fila por persona y concepto (lo que realmente hizo), sumando todos los certificados y lo en curso.
 * Facturado VMOS = días × tarifa; de eso, el grossing up es lo que el extranjero paga de más sobre la tarifa local.
 * Tarifa Aequora = Company Man + transferencia a Aequora. Margen TM = facturado sin grossing up − tarifa Aequora.
 * Grossing up a distribuir = grossing up cobrado − retención del exterior (si se paga).
 */
export function porPersonaConcepto(filas, tarifas) {
  const g = new Map();
  for (const f of filas) {
    for (const l of f.economia?.costos ?? []) {
      const c = claveConcepto(l);
      const clave = `${l.persona_id}|${c}`;
      if (!g.has(clave)) g.set(clave, { persona_id: l.persona_id, persona: l.persona, categoria: l.categoria, concepto: c, dias: 0, facturado: 0, grossup: 0, aequora: 0, cm: 0, transferencia: 0, margenTM: 0, retencion: 0, aDistribuir: 0 });
      const x = g.get(clave);
      const facturado = Number(l.importe ?? round2(l.dias * l.tarifa));
      const local = l.categoria === 'extranjero' ? tarifaVigente(tarifas, l.concepto, 'local', l.desde)?.tarifa : null;
      const grossup = local != null ? round2(facturado - l.dias * Number(local)) : 0;
      const cm = Number(l.neto);
      const transferencia = Number(l.aequora);
      x.dias += l.dias;
      x.facturado = round2(x.facturado + facturado);
      x.grossup = round2(x.grossup + grossup);
      x.cm = round2(x.cm + cm);
      x.transferencia = round2(x.transferencia + transferencia);
      x.aequora = round2(x.aequora + cm + transferencia);
      x.margenTM = round2(x.margenTM + facturado - grossup - cm - transferencia);
      x.retencion = round2(x.retencion + Number(l.retencion ?? 0));
      x.aDistribuir = round2(x.aDistribuir + grossup - Number(l.retencion ?? 0));
    }
  }
  return [...g.values()].sort((a, b) => a.persona.localeCompare(b.persona) || ORDEN.indexOf(a.concepto) - ORDEN.indexOf(b.concepto));
}

/** Cuadros de resultados de Aequora y de TM, sobre todos los certificados y lo en curso. */
export function cuadrosResultados(filas, tarifas, costos, reembolsables) {
  const lineas = porPersonaConcepto(filas, tarifas);
  const r = repartijas(filas, costos ?? [], reembolsables ?? []);
  const s = (k) => sumar(lineas, (x) => x[k]);
  const t = (k) => sumar(r, (x) => x[k]);
  const fee = sumar(filas, (f) => Number(f.totales?.fee ?? 0));
  const hes = sumar(filas, (f) => (f.certificado?.hes_total != null ? Number(f.certificado.hes_total) - Number(f.totales.total) : 0));

  const aPagar = t('aPagarAequora');
  const aequora = {
    tarifa: s('aequora'),
    cm: s('cm'),
    transferenciaDias: s('transferencia'),
    ajustes: round2(aPagar - s('transferencia')), // costos y reembolsables cruzados entre las empresas
    aTransferir: aPagar,
    gastosPropios: round2(t('costosAequora') + t('reembolsablesAequora')),
    resultado: t('resultadoAequora'),
  };
  const margenDias = s('margenTM');
  const otros = round2(t('margenTM') - margenDias - s('grossup') - fee - hes); // costos internos de TM, netos de recuperos
  const tm = {
    margenDias, fee, hes, otros,
    resultado: round2(margenDias + fee + hes + otros),
    grossup: s('grossup'), retencion: s('retencion'), aDistribuir: s('aDistribuir'),
  };
  return { lineas, aequora, tm };
}

/**
 * Resultado de Terra Mare por certificado (y lo en curso), en 5 líneas para management:
 * ingreso por los días (margen sobre la tarifa Aequora, con el ajuste de la HES), fee de reembolsables,
 * su parte del grossing up (pct % de lo cobrado; null = a definir), gastos internos y resultado.
 */
export function resultadoTM(filas, tarifas, costos, reembolsables, pctGrossup) {
  const r = repartijas(filas, costos ?? [], reembolsables ?? []);
  const pct = pctGrossup == null ? 0 : Number(pctGrossup) / 100;
  const columnas = r.map((x) => {
    const f = x.fila;
    const l = porPersonaConcepto([f], tarifas);
    const margenDias = sumar(l, (y) => y.margenTM);
    const grossup = sumar(l, (y) => y.grossup);
    const fee = round2(Number(f.totales?.fee ?? 0));
    const hes = f.certificado?.hes_total != null ? round2(Number(f.certificado.hes_total) - Number(f.totales.total)) : 0;
    // Lo que TM compra por cuenta de Aequora se le cobra con un recargo: ese % es ingreso de TM.
    const compras = round2(sumar(x.costos.filter((c) => c.pagado_por === 'tm' && c.a_cargo_de === 'aequora'), (c) => aTrasladar(c) - Number(c.importe_usd)));
    const gastos = round2(margenDias + grossup + fee + hes + compras - x.margenTM); // costos propios de TM
    const ingresoTM = round2(margenDias + hes);
    const grossupTM = round2(grossup * pct);
    return { fila: f, ingresoTM, fee, compras, grossup, grossupTM, gastos, resultado: round2(ingresoTM + fee + compras + grossupTM - gastos) };
  });
  const total = Object.fromEntries(['ingresoTM', 'fee', 'compras', 'grossup', 'grossupTM', 'gastos', 'resultado'].map((k) => [k, sumar(columnas, (c) => c[k])]));
  return { columnas, total };
}

/**
 * Resultado de Aequoramarine por certificado, en 5 líneas: lo que cobra por los días (tarifa Aequora),
 * los Company Man (TM los paga por su cuenta), su parte del grossing up (100 − pct %), gastos netos
 * (costos que le corresponden, netos de lo que pagó por TM) y resultado.
 */
export function resultadoAequora(filas, tarifas, costos, reembolsables, pctGrossupTM) {
  const r = repartijas(filas, costos ?? [], reembolsables ?? []);
  const pct = pctGrossupTM == null || pctGrossupTM === '' ? null : 1 - Number(pctGrossupTM) / 100;
  const columnas = r.map((x) => {
    const grossup = sumar(porPersonaConcepto([x.fila], tarifas), (y) => y.grossup);
    const tarifa = round2(x.aequoraBruto);
    const cm = round2(x.pagoCM);
    const grossupAequora = pct == null ? 0 : round2(grossup * pct);
    const gastos = round2(tarifa - cm - x.resultadoAequora);
    return { fila: x.fila, tarifa, cm, grossupAequora, gastos, resultado: round2(tarifa - cm + grossupAequora - gastos) };
  });
  const total = Object.fromEntries(['tarifa', 'cm', 'grossupAequora', 'gastos', 'resultado'].map((k) => [k, sumar(columnas, (c) => c[k])]));
  return { columnas, total };
}

/** Resultado total del proyecto por certificado: facturado − Company Man − reembolsables − gastos (TM + Aequora). */
export function resultadoTotal(filas, costos, reembolsables) {
  const r = repartijas(filas, costos ?? [], reembolsables ?? []);
  const columnas = r.map((x) => {
    const facturado = round2(x.facturado);
    const cm = round2(x.pagoCM);
    const reemb = round2(x.reembolsables);
    const gastos = round2(x.costosTM + x.costosAequora);
    return { fila: x.fila, facturado, cm, reemb, gastos, resultado: round2(facturado - cm - reemb - gastos) };
  });
  const total = Object.fromEntries(['facturado', 'cm', 'reemb', 'gastos', 'resultado'].map((k) => [k, sumar(columnas, (c) => c[k])]));
  return { columnas, total };
}
