// Después de presentar: HES, factura, mail de envío y vencimiento.
import { diaSemana, round2, sumarDias } from './fechas.js';

export const ESTADOS = ['borrador', 'presentado', 'hes_recibida', 'facturado', 'cobrado'];
export const ESTADO_NOMBRE = { borrador: 'Borrador', presentado: 'Presentado', hes_recibida: 'HES recibida', facturado: 'Facturado', cobrado: 'Cobrado' };

/** Diferencia HES − certificado. Si no es 0 hay que avisar y facturar por el total de la HES. */
export function controlHes(totalCertificado, totalHes) {
  if (totalHes == null || totalHes === '') return { diferencia: null, aFacturar: round2(totalCertificado), avisar: false };
  const diferencia = round2(Number(totalHes) - Number(totalCertificado));
  return { diferencia, aFacturar: round2(totalHes), avisar: diferencia !== 0 };
}

/** Vencimiento = recepción de la factura + N días corridos. */
export const vencimiento = (recepcion, dias = 30) => sumarDias(recepcion, dias);

/** Días de pago del cliente (0 = domingo … 6 = sábado). VMOS paga lunes y jueves. */
export const DIAS_PAGO_VMOS = [1, 4];

/** Primer día de pago igual o posterior a la fecha. */
export function proximoDiaDePago(fecha, dias = DIAS_PAGO_VMOS) {
  if (!dias?.length) return fecha;
  let f = fecha;
  for (let i = 0; i < 7 && !dias.includes(diaSemana(f)); i++) f = sumarDias(f, 1);
  return f;
}

export const fechaDeCobro = (recepcion, plazo = 30, dias = DIAS_PAGO_VMOS) => {
  const v = vencimiento(recepcion, plazo);
  return { vencimiento: v, cobro: proximoDiaDePago(v, dias) };
};

/** "A 00003-00000027" → { letra: 'A', pv: '00003', numero: '00000027' }. */
export function partirFactura(texto) {
  const m = String(texto ?? '').toUpperCase().match(/([ABCEM])?\s*(\d{1,5})\s*-\s*(\d{1,8})/);
  if (!m) return null;
  return { letra: m[1] ?? 'A', pv: m[2].padStart(5, '0'), numero: m[3].padStart(8, '0') };
}

/** Asunto del mail de envío de factura: "EMISOR – CUIT – FC {PV}A{Número} – {Pedido}". */
export function asuntoMail({ emisor, cuit, factura, pedido }) {
  const f = partirFactura(factura);
  const fc = f ? `FC ${f.pv}${f.letra}${f.numero}` : 'FC';
  return [emisor, cuit, fc, pedido].filter(Boolean).join(' – ');
}

const fechaAr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** Observaciones de la factura: contrato, pedido, HES, período y la cláusula que pide el contrato. */
export function observacionesFactura({ contrato, pedido, hes, desde, hasta, clausula }) {
  return [
    contrato && `Contrato N° ${contrato}`,
    pedido && `Pedido N° ${pedido}`,
    hes && `HES N° ${hes}`,
    desde && hasta && `Período del servicio: ${fechaAr(desde)} al ${fechaAr(hasta)}`,
    clausula,
  ].filter(Boolean).join(' · ');
}

const IVA_FACTURA = 0.21;
const montoAr = (n) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Estado que corresponde a lo cargado (un borrador sigue siendo borrador). */
export function estadoSegun(c) {
  if (!c || c.estado === 'borrador') return 'borrador';
  if (c.cobro_fecha) return 'cobrado';
  if (String(c.factura_nro ?? '').trim()) return 'facturado';
  if (String(c.hes_nro ?? '').trim()) return 'hes_recibida';
  return 'presentado';
}

/**
 * Datos para hacer la factura: se factura por el total de la HES (si no hay HES, por el certificado), en USD,
 * con un ítem por el neto e IVA 21 %. `tc` = { valor, fecha } del día hábil anterior a la emisión.
 */
export function datosFactura({ proyecto, certificado, tc, ivaPct = IVA_FACTURA }) {
  const c = certificado;
  const d = proyecto?.datos ?? {};
  const hes = controlHes(c.total, c.hes_total);
  const neto = hes.aFacturar;
  const iva = round2(neto * ivaPct);
  const total = round2(neto + iva);
  const valorTc = tc?.valor != null ? Number(tc.valor) : null;
  const ars = valorTc ? { neto: round2(neto * valorTc), iva: round2(iva * valorTc), total: round2(total * valorTc) } : null;
  return {
    tipo: 'Factura A', cliente: proyecto?.cliente ?? '', clienteCuit: proyecto?.cliente_cuit ?? '', moneda: 'USD', cancelaMismaMoneda: 'No',
    tc: valorTc, tcFecha: tc?.fecha ?? null, desde: c.desde, hasta: c.hasta,
    item: `Servicio ${proyecto?.nombre ?? ''} – Certificado N.º ${c.numero} – período ${fechaAr(c.desde)} al ${fechaAr(c.hasta)}`.replace(/\s+/g, ' '),
    neto, ivaPct, iva, total, ars, hes,
    observaciones: observacionesFactura({ contrato: proyecto?.contrato_nro, pedido: proyecto?.pedido_nro, hes: c.hes_nro, desde: c.desde, hasta: c.hasta, clausula: d.clausula_factura }),
  };
}

/** Mail de envío de la factura (uno por factura). */
export function mailFactura({ proyecto, certificado }) {
  const c = certificado;
  const d = proyecto?.datos ?? {};
  const f = partirFactura(c.factura_nro);
  const factura = f ? `${f.letra} ${f.pv}-${f.numero}` : (c.factura_nro || '');
  const total = c.hes_total ?? c.total;
  const cuerpo = [
    'Estimados:',
    '',
    `Adjuntamos la factura ${factura}${c.factura_fecha ? ` del ${fechaAr(c.factura_fecha)}` : ''} correspondiente al certificado N.º ${c.numero} del servicio ${proyecto?.nombre ?? ''}, período ${fechaAr(c.desde)} al ${fechaAr(c.hasta)}.`,
    '',
    [proyecto?.contrato_nro && `Contrato: ${proyecto.contrato_nro}`, proyecto?.pedido_nro && `Pedido: ${proyecto.pedido_nro}`, c.hes_nro && `HES: ${c.hes_nro}`, total != null && `Importe neto: USD ${montoAr(total)} + IVA`].filter(Boolean).join('\n'),
    '',
    'Se adjuntan la factura, el pedido y la HES.',
    '',
    'Saludos cordiales,',
    ...[d.firmante, d.emisor].filter(Boolean),
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return {
    para: d.mail_facturas ?? '',
    asunto: asuntoMail({ emisor: (d.emisor || '').toUpperCase(), cuit: d.emisor_cuit, factura: c.factura_nro, pedido: proyecto?.pedido_nro }),
    cuerpo,
  };
}

/** Alertas del seguimiento de un certificado a la fecha `hoy`. */
export function alertasSeguimiento(c, hoy) {
  const a = [];
  if (!c || c.estado === 'borrador') return a;
  const hes = controlHes(c.total, c.hes_total);
  if (hes.avisar) a.push(`La HES difiere del certificado en USD ${montoAr(hes.diferencia)}: se factura por el total de la HES.`);
  if (c.factura_nro && c.factura_fecha && !c.mail_enviado && !c.factura_recepcion && hoy > sumarDias(c.factura_fecha, 2)) {
    a.push(`La factura es del ${fechaAr(c.factura_fecha)} y no figura enviada: el cliente pide enviarla dentro de las 48 h.`);
  }
  if (c.factura_nro && !c.factura_recepcion) a.push('Falta la fecha de recepción de la factura para calcular el vencimiento.');
  if (!c.cobro_fecha && c.cobro_estimado && hoy > c.cobro_estimado) a.push(`Cobro atrasado: se esperaba el ${fechaAr(c.cobro_estimado)}.`);
  if (c.cobro_fecha && !c.iva_cobro) a.push('Falta indicar si el IVA se cobró en efectivo o en CERTIVA.');
  return a;
}
