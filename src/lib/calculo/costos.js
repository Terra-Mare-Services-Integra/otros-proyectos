// Costo interno (nunca va al cliente): pago a los Company Man, Aequora y margen bruto.
import { diasEntre, round2, sumar, sumarDias, ultimoDiaDelMes } from './fechas.js';

const CAMPOS_CM = ['neto_dia', 'cm_overlap', 'cm_mob_demob', 'cm_standby'];
const vigente = (filas, fecha) =>
  [...filas].sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde)).filter((p) => p.vigente_desde <= fecha).at(-1) ?? null;

/**
 * Parámetros vigentes a una fecha (última fila general con vigente_desde ≤ fecha). Con `personaId`, la tarifa de ese
 * Company Man vigente a la fecha reemplaza las columnas CM (la general queda de respaldo si no tiene ninguna).
 */
export function parametrosVigentes(parametros, fecha, personaId) {
  const general = vigente((parametros ?? []).filter((p) => !p.persona_id), fecha);
  if (!general || !personaId) return general;
  const propia = vigente((parametros ?? []).filter((p) => p.persona_id === personaId), fecha);
  if (!propia) return general;
  // La tarifa de la persona manda entera: un concepto vacío es "igual que su Offshore".
  const r = { ...general, propia: true };
  for (const k of CAMPOS_CM) r[k] = propia[k] === '' ? null : propia[k];
  if (r.neto_dia == null) r.neto_dia = general.neto_dia;
  return r;
}

const aequoraPorTipo = (p, tipo) =>
  Number(
    { offshore: p.aequora_offshore, overlap: p.aequora_overlap, mob: p.aequora_mob_demob, demob: p.aequora_mob_demob, standby: p.aequora_standby }[tipo] ?? 0,
  );

const num = (v) => (v == null || v === '' ? null : Number(v));

/** Lo que cobra el Company Man por día según el concepto (igual para local y extranjero). */
export const tarifaCM = (p, tipo) =>
  num({ offshore: p.neto_dia, overlap: p.cm_overlap, mob: p.cm_mob_demob, demob: p.cm_mob_demob, standby: p.cm_standby }[tipo]) ?? Number(p.neto_dia);

/** Lo que cobra Aequora por día (total, incluye lo que TM le paga directo al Company Man). */
export const aequoraDia = (p, tipo) =>
  num({ offshore: p.aequora_dia_offshore, overlap: p.aequora_dia_overlap, mob: p.aequora_dia_mob_demob, demob: p.aequora_dia_mob_demob, standby: p.aequora_dia_standby }[tipo])
  ?? round2(tarifaCM(p, tipo) + aequoraPorTipo(p, tipo));

/**
 * Costo de cada línea certificada (se paga por el tipo de día real, no por cómo se certificó).
 * Local: factura días × neto. Extranjero: factura días × neto × (1 + gross-up) y TM retiene la diferencia.
 * Redondeo por línea, como la planilla de seguimiento.
 */
export function costoLineas(lineas, parametros) {
  const errores = [];
  const costos = (lineas ?? []).map((l) => {
    const p = parametrosVigentes(parametros, l.desde, l.persona_id);
    if (!p) {
      errores.push(`No hay parámetros de pago vigentes al ${l.desde}.`);
      return { ...l, neto: 0, aFacturar: 0, retencion: 0, aequora: 0 };
    }
    const cm = tarifaCM(p, l.tipo);
    const neto = round2(l.dias * cm);
    // Costo para TM: el extranjero lleva además el grossing up de la retención del exterior.
    const aFacturar = l.categoria === 'extranjero' ? round2(l.dias * cm * (1 + Number(p.grossup_extranjero))) : neto;
    return { ...l, neto, aFacturar, retencion: round2(aFacturar - neto), aequora: round2(l.dias * (aequoraDia(p, l.tipo) - cm)) };
  });
  return { costos, errores };
}

export const IVA = 0.21;

/**
 * Lo que factura cada Company Man a TM y Aequora en el certificado.
 * `personal` aporta la condición fiscal: un local Responsable Inscripto factura además el IVA.
 */
export function aFacturarPorBeneficiario(costos, personal = [], ivaPct = IVA) {
  const condicion = new Map((personal ?? []).map((p) => [p.id, p.condicion_fiscal]));
  const grupos = new Map();
  for (const c of costos ?? []) {
    if (!grupos.has(c.persona_id)) grupos.set(c.persona_id, { persona_id: c.persona_id, nombre: c.persona, categoria: c.categoria, lineas: [] });
    grupos.get(c.persona_id).lineas.push(c);
  }
  const personas = [...grupos.values()].map((g) => {
    const aFacturar = sumar(g.lineas, (l) => l.aFacturar);
    const neto = sumar(g.lineas, (l) => l.neto);
    const ri = g.categoria === 'local' && condicion.get(g.persona_id) === 'RI';
    return {
      persona_id: g.persona_id, nombre: g.nombre, categoria: g.categoria, condicion_fiscal: condicion.get(g.persona_id) ?? null,
      dias: g.lineas.reduce((a, l) => a + l.dias, 0), aFacturar, retencion: round2(aFacturar - neto), neto,
      iva: ri ? round2(aFacturar * ivaPct) : 0,
    };
  });
  const aequora = sumar(costos ?? [], (c) => c.aequora);
  return { personas, aequora: { aFacturar: aequora, retencion: 0, neto: aequora } };
}

/** Margen bruto TM = tarifados + fee − pago CM − Aequora (antes de IIBB, débitos/créditos y estructura). */
export const margenBruto = ({ tarifados, fee, pagoCM, aequora }) =>
  round2(Number(tarifados) + Number(fee) - Number(pagoCM) - Number(aequora));

/** Resumen económico de un certificado (o de un borrador). */
export function economia(cert, parametros, personal, ivaPct = IVA) {
  const { costos, errores } = costoLineas(cert?.lineas, parametros);
  const benef = aFacturarPorBeneficiario(costos, personal, ivaPct);
  const pagoCM = sumar(benef.personas, (p) => p.aFacturar);
  return {
    costos, errores, ...benef, pagoCM,
    margen: margenBruto({ tarifados: cert.totales.tarifados, fee: cert.totales.fee, pagoCM, aequora: benef.aequora.aFacturar }),
  };
}

/**
 * Lo que cada Company Man le factura a TM, por mes calendario, desde los movimientos (no depende de certificar).
 * Cada día se paga a la tarifa del Company Man para ese concepto, igual para local y extranjero. `grossup` es el costo
 * adicional para TM por la retención del exterior de los extranjeros (no va en la factura del Company Man).
 * Redondeo por tramo de movimiento dentro del mes, como la planilla. Los movimientos en curso cuentan hasta `tope`;
 * `proyectado` los estira hasta fin de ese mes (si la persona sigue a bordo).
 */
export function facturacionPersonal({ movimientos, personal, parametros, tope, ivaPct = IVA }) {
  const personas = new Map((personal ?? []).map((p) => [p.id, p]));
  const filas = new Map();
  const errores = new Set();
  for (const m of movimientos ?? []) {
    const p = personas.get(m.persona_id);
    if (!p) continue;
    const fin = m.hasta ?? tope;
    if (fin < m.desde) continue;
    // Se parte el movimiento por mes; si está en curso, se proyecta hasta fin del mes de `tope`.
    const finProyectado = m.hasta ?? ultimoDiaDelMes(tope);
    for (let ini = m.desde; ini <= finProyectado; ini = sumarDias(ultimoDiaDelMes(ini), 1)) {
      const mes = ini.slice(0, 7);
      const hastaMes = ultimoDiaDelMes(ini) < finProyectado ? ultimoDiaDelMes(ini) : finProyectado;
      const real = hastaMes <= fin ? hastaMes : fin;
      const diasReal = real >= ini ? diasEntre(ini, real) : 0;
      const diasProy = diasEntre(ini, hastaMes);
      const par = parametrosVigentes(parametros, ini, p.id);
      if (!par) { errores.add(`No hay parámetros de pago vigentes al ${ini}.`); continue; }
      const factor = p.categoria === 'extranjero' ? 1 + Number(par.grossup_extranjero) : 1;
      const clave = `${p.id}|${mes}`;
      if (!filas.has(clave)) {
        filas.set(clave, { persona_id: p.id, nombre: p.nombre, categoria: p.categoria, condicion_fiscal: p.condicion_fiscal ?? null, identificacion: p.identificacion ?? '', mes, porTipo: {}, importePorTipo: {}, tarifaPorTipo: {}, desde: null, hasta: null, dias: 0, neto: 0, aFacturar: 0, diasProyectados: 0, aFacturarProyectado: 0, enCurso: false });
      }
      const f = filas.get(clave);
      f.porTipo[m.tipo] = (f.porTipo[m.tipo] ?? 0) + diasReal;
      const cm = tarifaCM(par, m.tipo);
      f.importePorTipo[m.tipo] = round2((f.importePorTipo[m.tipo] ?? 0) + round2(diasReal * cm));
      f.tarifaPorTipo[m.tipo] = cm;
      if (diasReal > 0) {
        if (!f.desde || ini < f.desde) f.desde = ini;
        if (!f.hasta || real > f.hasta) f.hasta = real;
      }
      f.dias += diasReal;
      f.neto = round2(f.neto + round2(diasReal * cm));
      f.aFacturar = f.neto;
      f.grossup = round2((f.grossup ?? 0) + round2(diasReal * cm * factor) - round2(diasReal * cm));
      f.diasProyectados += diasProy;
      f.aFacturarProyectado = round2(f.aFacturarProyectado + round2(diasProy * cm));
      if (!m.hasta) f.enCurso = true;
    }
  }
  const lista = [...filas.values()].map((f) => {
    const ri = f.categoria === 'local' && f.condicion_fiscal === 'RI';
    return { ...f, grossup: f.grossup ?? 0, iva: ri ? round2(f.aFacturar * ivaPct) : 0, total: ri ? round2(f.aFacturar * (1 + ivaPct)) : f.aFacturar };
  });
  return { filas: lista, errores: [...errores] };
}

