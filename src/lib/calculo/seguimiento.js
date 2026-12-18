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
