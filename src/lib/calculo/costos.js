// Costo interno (nunca va al cliente): pago a los Company Man, Aequora y margen bruto.
import { round2, sumar } from './fechas.js';

/** Parámetros vigentes a una fecha (última fila con vigente_desde ≤ fecha). */
export const parametrosVigentes = (parametros, fecha) =>
  [...(parametros ?? [])].sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde)).filter((p) => p.vigente_desde <= fecha).at(-1) ?? null;

const aequoraPorTipo = (p, tipo) =>
  Number(
    { offshore: p.aequora_offshore, overlap: p.aequora_overlap, mob: p.aequora_mob_demob, demob: p.aequora_mob_demob, standby: p.aequora_standby }[tipo] ?? 0,
  );

/**
 * Costo de cada línea certificada (se paga por el tipo de día real, no por cómo se certificó).
 * Local: factura días × neto. Extranjero: factura días × neto × (1 + gross-up) y TM retiene la diferencia.
 * Redondeo por línea, como la planilla de seguimiento.
 */
export function costoLineas(lineas, parametros) {
  const errores = [];
  const costos = (lineas ?? []).map((l) => {
    const p = parametrosVigentes(parametros, l.desde);
    if (!p) {
      errores.push(`No hay parámetros de pago vigentes al ${l.desde}.`);
      return { ...l, neto: 0, aFacturar: 0, retencion: 0, aequora: 0 };
    }
    const neto = round2(l.dias * Number(p.neto_dia));
    const aFacturar = l.categoria === 'extranjero' ? round2(l.dias * Number(p.neto_dia) * (1 + Number(p.grossup_extranjero))) : neto;
    return { ...l, neto, aFacturar, retencion: round2(aFacturar - neto), aequora: round2(l.dias * aequoraPorTipo(p, l.tipo)) };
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
