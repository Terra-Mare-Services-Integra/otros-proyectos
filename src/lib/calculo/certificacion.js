// Certificación al cliente: tramos de días → líneas tarifadas → resumen por concepto + reembolsables + fee.
import { diasEntre, round2, sumar, sumarDias } from './fechas.js';
import { tramosDelPeriodo } from './dias.js';
import { totalesReembolsables } from './reembolsables.js';

export const CATEGORIAS = { local: 'Local', extranjero: 'Extranjero' };

/** Concepto tarifario de un movimiento. Mob y Demob comparten tarifa; el Overlap del saliente puede ir como Offshore. */
export const conceptoDe = (m) =>
  m.tipo === 'mob' || m.tipo === 'demob' ? 'mob_demob' : m.tipo === 'overlap' ? m.certifica_como || 'overlap' : m.tipo;

const DETALLE_TIPO = { mob: 'Movilización', demob: 'Desmovilización', offshore: 'Offshore Service Day', overlap: 'Relevo', standby: 'Standby / Delay' };

/** En un Overlap, el saliente es el que después baja (Demob); el resto es el entrante. */
export function rolRelevo(movimientos, m) {
  const siguiente = (movimientos ?? [])
    .filter((o) => o.persona_id === m.persona_id && o.desde > (m.hasta ?? m.desde))
    .sort((a, b) => a.desde.localeCompare(b.desde))[0];
  return siguiente?.tipo === 'demob' ? 'saliente' : 'entrante';
}

const versiones = (tarifas, concepto, categoria) =>
  (tarifas ?? []).filter((t) => t.concepto === concepto && t.categoria === categoria).sort((a, b) => a.vigente_desde.localeCompare(b.vigente_desde));

/** Tarifa vigente a una fecha (la última con vigente_desde ≤ fecha), o null. */
export const tarifaVigente = (tarifas, concepto, categoria, fecha) =>
  versiones(tarifas, concepto, categoria).filter((t) => t.vigente_desde <= fecha).at(-1) ?? null;

/** Parte un tramo en los días en que cambia la tarifa. */
function partirPorVigencia(tramo, lista) {
  const cortes = lista.map((t) => t.vigente_desde).filter((f) => f > tramo.desde && f <= tramo.hasta);
  const partes = [];
  let desde = tramo.desde;
  for (const c of cortes) {
    partes.push({ ...tramo, desde, hasta: sumarDias(c, -1), dias: diasEntre(desde, sumarDias(c, -1)) });
    desde = c;
  }
  partes.push({ ...tramo, desde, hasta: tramo.hasta, dias: diasEntre(desde, tramo.hasta) });
  return partes;
}

/**
 * Líneas tarifadas del período [desde, hasta]: una por tramo de movimiento (partido al cierre y por vigencia de tarifa).
 * Devuelve { lineas, errores }; un tramo sin persona o sin tarifa vigente va a errores y no se certifica.
 */
export function lineasTarifadas({ movimientos, personal, tarifas, desde, hasta }) {
  const personas = new Map((personal ?? []).map((p) => [p.id, p]));
  const lineas = [];
  const errores = [];
  for (const tramo of tramosDelPeriodo(movimientos, desde, hasta)) {
    const p = personas.get(tramo.persona_id);
    if (!p) { errores.push(`Movimiento del ${tramo.desde} sin persona del proyecto.`); continue; }
    const concepto = conceptoDe(tramo);
    const base = {
      movimiento_id: tramo.id ?? null, persona_id: p.id, persona: p.nombre, categoria: p.categoria, tipo: tramo.tipo, concepto,
      detalle: tramo.tipo === 'overlap' ? `${DETALLE_TIPO.overlap} (${rolRelevo(movimientos, tramo)})` : DETALLE_TIPO[tramo.tipo],
    };
    const lista = versiones(tarifas, concepto, p.categoria);
    const partes = tramo.tarifa_manual != null ? [tramo] : partirPorVigencia(tramo, lista);
    for (const parte of partes) {
      const t = tramo.tarifa_manual != null ? null : tarifaVigente(tarifas, concepto, p.categoria, parte.desde);
      const tarifa = tramo.tarifa_manual != null ? Number(tramo.tarifa_manual) : t?.tarifa != null ? Number(t.tarifa) : null;
      if (tarifa == null) {
        errores.push(`${p.nombre}: no hay tarifa vigente de ${concepto} ${CATEGORIAS[p.categoria]} al ${parte.desde}.`);
        continue;
      }
      lineas.push({ ...base, etiqueta: t?.etiqueta ?? etiquetaPorDefecto(tarifas, concepto, p.categoria), desde: parte.desde, hasta: parte.hasta, dias: parte.dias, tarifa, importe: round2(parte.dias * tarifa) });
    }
  }
  const primerDia = new Map();
  for (const l of lineas) if (!primerDia.has(l.persona_id) || l.desde < primerDia.get(l.persona_id)) primerDia.set(l.persona_id, l.desde);
  lineas.sort((a, b) => primerDia.get(a.persona_id).localeCompare(primerDia.get(b.persona_id)) || a.persona.localeCompare(b.persona) || a.desde.localeCompare(b.desde));
  return { lineas, errores };
}

const etiquetaPorDefecto = (tarifas, concepto, categoria) =>
  versiones(tarifas, concepto, categoria).at(-1)?.etiqueta ?? `${concepto} ${CATEGORIAS[categoria] ?? categoria}`;

/**
 * Resumen por concepto como en el certificado del cliente: cantidades Anterior / Actual / Acumulado e importes.
 * `anteriores` = líneas de detalle de certificados anteriores ({ concepto, categoria, tarifa, cantidad }).
 * Las filas salen en el orden de las tarifas; una fila con siempre_visible = false aparece solo si tiene días.
 */
export function resumenConceptos({ lineas, tarifas, anteriores = [], fecha }) {
  const filas = new Map();
  const clave = (c, cat, t) => `${c}|${cat}|${Number(t)}`;
  const vigentes = new Map();
  for (const t of tarifas ?? []) {
    const k = `${t.concepto}|${t.categoria}`;
    const actual = vigentes.get(k);
    const vale = !fecha || t.vigente_desde <= fecha;
    if (vale && (!actual || t.vigente_desde > actual.vigente_desde)) vigentes.set(k, t);
  }
  for (const t of vigentes.values()) {
    if (t.tarifa == null) continue;
    filas.set(clave(t.concepto, t.categoria, t.tarifa), {
      concepto: t.concepto, categoria: t.categoria, etiqueta: t.etiqueta, orden: t.orden ?? 0, unidad: t.unidad ?? 'DIA',
      tarifa: Number(t.tarifa), siempre: t.siempre_visible !== false, anterior: 0, actual: 0,
    });
  }
  const sumarA = (l, campo, cantidad) => {
    const k = clave(l.concepto, l.categoria, l.tarifa);
    if (!filas.has(k)) {
      const t = vigentes.get(`${l.concepto}|${l.categoria}`);
      filas.set(k, { concepto: l.concepto, categoria: l.categoria, etiqueta: l.etiqueta ?? t?.etiqueta ?? l.concepto, orden: (t?.orden ?? 99) + 0.5, unidad: 'DIA', tarifa: Number(l.tarifa), siempre: false, anterior: 0, actual: 0 });
    }
    filas.get(k)[campo] += Number(cantidad);
  };
  for (const l of anteriores) sumarA(l, 'anterior', l.cantidad);
  for (const l of lineas ?? []) sumarA(l, 'actual', l.dias);
  return [...filas.values()]
    .filter((f) => f.siempre || f.anterior || f.actual)
    .sort((a, b) => a.orden - b.orden)
    .map((f) => ({
      ...f,
      acumulado: f.anterior + f.actual,
      importeAnterior: round2(f.anterior * f.tarifa),
      importeActual: round2(f.actual * f.tarifa),
      importeAcumulado: round2((f.anterior + f.actual) * f.tarifa),
    }));
}

/**
 * Reembolsables que entran en el certificado: los no certificados (o ya de este certificado) con fecha ≤ cierre.
 * Los de fecha anterior al período (llegaron tarde) entran igual y se marcan `atrasado`.
 */
export const reembolsablesDelPeriodo = (reembolsables, desde, hasta, certificadoId = null) =>
  (reembolsables ?? [])
    .filter((r) => r.fecha <= hasta && (!r.certificado_id || r.certificado_id === certificadoId))
    .map((r) => ({ ...r, atrasado: r.fecha < desde }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.numero).localeCompare(String(b.numero)));

/**
 * Arma el certificado completo del período.
 * `reembolsables` deben venir ya convertidos (importe_usd). `anteriores` = { detalle: [...], reembolsablesConFee }.
 */
export function certificar({ movimientos, personal, tarifas, reembolsables, feePct, desde, hasta, anteriores = {}, certificadoId = null }) {
  const { lineas, errores } = lineasTarifadas({ movimientos, personal, tarifas, desde, hasta });
  const resumen = resumenConceptos({ lineas, tarifas, anteriores: anteriores.detalle ?? [], fecha: hasta });
  const reemb = reembolsablesDelPeriodo(reembolsables, desde, hasta, certificadoId);
  for (const r of reemb) if (r.importe_usd == null) errores.push(`Comprobante ${r.tipo_comprobante} ${r.numero}: falta el tipo de cambio.`);
  const tr = totalesReembolsables(reemb, feePct);
  const tarifados = sumar(lineas, (l) => l.importe);
  const reembAnterior = round2(anteriores.reembolsablesConFee ?? 0);
  return {
    desde, hasta, lineas, resumen, reembolsables: reemb, errores,
    filaReembolsables: { anterior: reembAnterior, actual: tr.total, acumulado: round2(reembAnterior + tr.total) },
    totales: {
      tarifados,
      reembolsables: tr.usd,
      fee: tr.fee,
      reembolsablesConFee: tr.total,
      total: round2(tarifados + tr.total),
      anterior: round2(sumar(resumen, (f) => f.importeAnterior) + reembAnterior),
    },
  };
}

/** Control del Excel: total del detalle − total actual del resumen (tiene que dar 0). */
export const control = (cert) => round2(sumar(cert.lineas, (l) => l.importe) - sumar(cert.resumen, (f) => f.importeActual));
