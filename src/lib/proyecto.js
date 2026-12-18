// Armado de los datos de un proyecto para las pantallas (sobre las funciones puras de calculo/).
import { certificar } from './calculo/certificacion.js';
import { economia } from './calculo/costos.js';
import { round2, sumar, sumarDias } from './calculo/fechas.js';

/** Líneas de detalle de un certificado guardado (snapshot), con la forma que usan los cálculos. */
export const lineasDeItems = (items, certificadoId) =>
  (items ?? [])
    .filter((i) => i.certificado_id === certificadoId && i.nivel === 'detalle')
    .sort((a, b) => a.orden - b.orden)
    .map((i) => ({
      movimiento_id: i.movimiento_id, persona_id: i.persona_id, persona: i.persona, categoria: i.categoria, tipo: i.datos?.tipo ?? null,
      concepto: i.concepto, etiqueta: i.etiqueta, detalle: i.detalle, desde: i.desde, hasta: i.hasta,
      dias: Number(i.cantidad), tarifa: Number(i.tarifa), importe: Number(i.importe),
    }));

/** Lo certificado antes del certificado N (para Anterior / Acumulado). */
export function anterioresA(numero, certificados, items) {
  const previos = (certificados ?? []).filter((c) => c.numero < numero);
  const ids = new Set(previos.map((c) => c.id));
  return {
    detalle: (items ?? []).filter((i) => ids.has(i.certificado_id) && i.nivel === 'detalle').map((i) => ({ ...i, cantidad: Number(i.cantidad) })),
    reembolsablesConFee: sumar(previos, (c) => round2(Number(c.total_reembolsables ?? 0) + Number(c.fee ?? 0))),
  };
}

/** Período todavía no certificado: desde el día siguiente al último certificado (o el inicio) hasta `hasta`. */
export function periodoEnCurso(proyecto, certificados, movimientos, hasta) {
  const ultimo = [...(certificados ?? [])].sort((a, b) => b.hasta.localeCompare(a.hasta))[0];
  const primerMov = [...(movimientos ?? [])].sort((a, b) => a.desde.localeCompare(b.desde))[0]?.desde;
  const desde = ultimo ? sumarDias(ultimo.hasta, 1) : (proyecto?.fecha_inicio ?? primerMov ?? hasta);
  return desde <= hasta ? { desde, hasta } : null;
}

/** Próximo número de certificado. */
export const proximoNumero = (certificados) => (certificados ?? []).reduce((n, c) => Math.max(n, c.numero), 0) + 1;

/**
 * Una fila por certificado guardado (con su snapshot) y una fila "en curso" con lo cargado y no certificado.
 * Si `parametros` es null (usuario sin permiso de costos), no se calculan pago CM, Aequora ni margen.
 */
export function filasResumen(ctx, hasta) {
  const { proyecto, certificados, items, movimientos, personal, tarifas, reembolsables, parametros } = ctx;
  const ivaPct = Number(proyecto?.datos?.iva_pct ?? 0.21);
  const filas = [...(certificados ?? [])].sort((a, b) => a.numero - b.numero).map((c) => {
    const cert = {
      lineas: lineasDeItems(items, c.id),
      totales: { tarifados: Number(c.total_tarifados ?? 0), reembolsables: Number(c.total_reembolsables ?? 0), fee: Number(c.fee ?? 0), total: Number(c.total ?? 0) },
    };
    return { clave: c.id, certificado: c, desde: c.desde, hasta: c.hasta, ...cert, economia: parametros ? economia(cert, parametros, personal, ivaPct) : null };
  });
  const p = periodoEnCurso(proyecto, certificados, movimientos, hasta);
  if (p) {
    const cert = certificar({ movimientos, personal, tarifas, reembolsables, feePct: proyecto?.fee_pct, desde: p.desde, hasta: p.hasta });
    if (cert.lineas.length || cert.reembolsables.length) {
      filas.push({ clave: 'en-curso', certificado: null, desde: p.desde, hasta: p.hasta, ...cert, economia: parametros ? economia(cert, parametros, personal, ivaPct) : null });
    }
  }
  return filas;
}

/** Certificado en que quedó cada movimiento (por el snapshot): movimiento_id → [números]. */
export function certificadosPorMovimiento(certificados, items) {
  const num = new Map((certificados ?? []).map((c) => [c.id, c]));
  const m = new Map();
  for (const i of items ?? []) {
    if (!i.movimiento_id || !num.has(i.certificado_id)) continue;
    if (!m.has(i.movimiento_id)) m.set(i.movimiento_id, []);
    const c = num.get(i.certificado_id);
    if (!m.get(i.movimiento_id).some((x) => x.id === c.id)) m.get(i.movimiento_id).push(c);
  }
  return m;
}

/** Fecha hasta la que hace falta la serie de TC: 20 días antes del inicio del proyecto (fines de semana largos). */
export const desdeSerie = (proyecto) => sumarDias(proyecto?.fecha_inicio ?? '2026-01-01', -20);

