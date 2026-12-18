// Certificado como documento: del cálculo al snapshot que se guarda, y del snapshot a lo que muestran el Excel y el PDF.
// Funciones puras (sin Supabase ni DOM): se prueban con node --test.
import { resumenConceptos } from './calculo/certificacion.js';
import { ITEMS } from './calculo/reembolsables.js';
import { round2, sumar } from './calculo/fechas.js';
import { lineasDeItems, anterioresA } from './proyecto.js';
import { fecha } from './formato.js';


/** Snapshot (filas de op_certificado_items) de un certificado calculado con certificar(). */
export function itemsDelCertificado(cert, personal) {
  const nombre = new Map((personal ?? []).map((p) => [p.id, p.nombre]));
  return [
    ...cert.lineas.map((l, i) => ({
      orden: i + 1, nivel: 'detalle', concepto: l.concepto, categoria: l.categoria, etiqueta: l.etiqueta, detalle: l.detalle,
      persona: l.persona, persona_id: l.persona_id, movimiento_id: l.movimiento_id, reembolsable_id: null, desde: l.desde, hasta: l.hasta,
      cantidad: l.dias, tarifa: l.tarifa, importe: l.importe, datos: { tipo: l.tipo },
    })),
    ...cert.reembolsables.map((r, i) => ({
      orden: 100 + i + 1, nivel: 'reembolsable', concepto: r.item, categoria: null, etiqueta: r.concepto || '', detalle: `${r.tipo_comprobante} ${r.numero}`,
      persona: (r.personas ?? []).map((id) => nombre.get(id)).filter(Boolean).join(' / '), persona_id: null, movimiento_id: null, reembolsable_id: r.id,
      desde: r.fecha, hasta: r.fecha, cantidad: 1, tarifa: r.importe_usd, importe: r.importe_usd,
      datos: { proveedor: r.proveedor, neto_ars: r.neto_ars, tc: r.tc, tc_fecha: r.tc_fecha, ...(r.atrasado ? { atrasado: true } : {}) },
    })),
  ];
}

/** Cabecera (totales) para guardar el borrador. */
export const cabeceraDelCertificado = (cert) => ({
  desde: cert.desde, hasta: cert.hasta,
  total_tarifados: cert.totales.tarifados, total_reembolsables: cert.totales.reembolsables, fee: cert.totales.fee, total: cert.totales.total,
});

const periodoTexto = (desde, hasta) => `${fecha(desde)} al ${fecha(hasta)}`;

/**
 * Todo lo que va en el Excel y en el PDF de un certificado guardado, armado desde su snapshot.
 * `certificados` e `items` son los del proyecto (para Anterior / Acumulado).
 */
export function documentoCertificado({ proyecto, certificado, certificados, items, tarifas }) {
  const c = certificado;
  const d = proyecto?.datos ?? {};
  const feePct = Number(proyecto?.fee_pct ?? 0);
  const lineas = lineasDeItems(items, c.id);
  const anteriores = anterioresA(c.numero, certificados, items);
  const resumen = resumenConceptos({ lineas, tarifas, anteriores: anteriores.detalle, fecha: c.hasta });

  const reembolsables = (items ?? [])
    .filter((i) => i.certificado_id === c.id && i.nivel === 'reembolsable')
    .sort((a, b) => a.orden - b.orden)
    .map((i) => ({
      reembolsable_id: i.reembolsable_id, fecha: i.desde, proveedor: i.datos?.proveedor ?? '', comprobante: i.detalle, item: i.concepto,
      personas: i.persona, concepto: i.etiqueta, neto_ars: Number(i.datos?.neto_ars ?? 0), tc: Number(i.datos?.tc ?? 0), tc_fecha: i.datos?.tc_fecha ?? null,
      importe_usd: Number(i.importe), atrasado: !!i.datos?.atrasado || (i.desde && i.desde < c.desde),
    }));

  const tarifados = round2(sumar(lineas, (l) => l.importe));
  const reembUsd = round2(sumar(reembolsables, (r) => r.importe_usd));
  const fee = round2(reembUsd * feePct);
  const reembActual = round2(reembUsd + fee);
  const reembAnterior = round2(anteriores.reembolsablesConFee);
  const total = round2(tarifados + reembActual);
  const anterior = round2(sumar(resumen, (f) => f.importeAnterior) + reembAnterior);

  // Diferencias contra los totales guardados (tienen que dar 0).
  const controles = [
    ['tarifados', tarifados, Number(c.total_tarifados ?? 0)],
    ['reembolsables', reembUsd, Number(c.total_reembolsables ?? 0)],
    ['fee', fee, Number(c.fee ?? 0)],
    ['total', total, Number(c.total ?? 0)],
    ['detalle vs resumen', tarifados, round2(sumar(resumen, (f) => f.importeActual))],
  ].filter(([, a, b]) => round2(a - b) !== 0).map(([n, a, b]) => `${n}: ${a} ≠ ${b}`);

  return {
    numero: c.numero, desde: c.desde, hasta: c.hasta, estado: c.estado, periodo: periodoTexto(c.desde, c.hasta),
    proyectoCliente: d.proyecto_cliente || proyecto?.nombre || '',
    cliente: proyecto?.cliente ?? '', firmaCliente: d.firma_cliente || proyecto?.cliente || 'CLIENTE',
    emisor: d.emisor || 'Terra Mare Services SA', firmante: d.firmante ?? '',
    referenciaFee: d.referencia_fee ?? '', referenciaReembolsables: d.referencia_reembolsables ?? '',
    feePct,
    resumen: resumen.map((f) => ({ ...f, unidad: f.unidad ?? 'DIA' })),
    filaReembolsables: { anterior: reembAnterior, actual: reembActual, acumulado: round2(reembAnterior + reembActual) },
    lineas, reembolsables,
    totales: { tarifados, reembolsables: reembUsd, fee, reembolsablesConFee: reembActual, total, anterior, acumulado: round2(anterior + total) },
    notasDetalle: notasDetalle(lineas, c),
    notasReembolsables: notasReembolsables(reembolsables, c),
    controles,
  };
}

function notasDetalle(lineas, c) {
  const notas = [];
  const relevos = [...new Set(lineas.filter((l) => l.concepto === 'overlap').map((l) => l.desde))];
  for (const f of relevos) notas.push(`Relevo del ${fecha(f)}: cada profesional se certifica como Overlap Day en su categoría.`);
  const siguen = [...new Set(lineas.filter((l) => l.hasta === c.hasta && l.tipo !== 'demob').map((l) => l.persona))];
  for (const p of siguen) notas.push(`${p} continúa a bordo al cierre; los días posteriores al ${fecha(c.hasta)} se incluirán en el próximo certificado.`);
  notas.push('Fechas en azul: datos de entrada. Tarifas en verde: tomadas de la pestaña Resumen (Anexo I del Contrato).');
  return notas;
}

function notasReembolsables(reembolsables, c) {
  const notas = [
    'Todos los importes son netos de IVA (importe del comprobante menos el IVA discriminado).',
    `${Object.entries(ITEMS).map(([k, v]) => `${k} ${v}`).join(' · ')} (Anexo I, punto B).`,
    'Conversión a USD al tipo de cambio Banco Nación divisa vendedor del día de cada factura (si es día no hábil, el del último día hábil anterior).',
  ];
  for (const r of reembolsables.filter((x) => x.atrasado)) {
    notas.push(`${r.proveedor} ${r.comprobante} (${fecha(r.fecha)}): comprobante anterior al ${fecha(c.desde)} recibido después del certificado anterior.`);
  }
  notas.push('Comprobantes adjuntos a continuación del certificado, en el orden de esta tabla.');
  return notas;
}

/** Nombre de los archivos generados. */
export const nombreArchivo = (doc, ext) => `Certificado ${String(doc.numero).padStart(2, '0')} ${doc.desde} al ${doc.hasta}.${ext}`;
