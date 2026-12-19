import { round2, sumar } from './fechas.js';

/** Quién le paga a cada Company Man. Por defecto, Terra Mare. */
export const PAGADORES = { tm: 'Terra Mare', aequora: 'Aequoramarine (exterior)' };

/** Pago de un Company Man guardado en el proyecto: { fecha, por }. Acepta el formato viejo (solo la fecha). */
export function pagoCM(pagos, personaId) {
  const v = pagos?.[personaId];
  if (v == null) return { fecha: null, por: 'tm' };
  if (typeof v === 'string') return { fecha: v, por: 'tm' };
  return { fecha: v.fecha ?? null, por: v.por ?? 'tm' };
}

/**
 * Movimientos de caja de Terra Mare y quién pagó cada cosa.
 * - Entra: el cobro de cada certificado (real o estimado).
 * - Sale: cada Company Man que paga TM, la transferencia a Aequora, y los reembolsables y costos que pagó TM.
 * Lo que paga Aequora desde el exterior se lista (importe 0 para TM), y se le transfiere a Aequora además de su parte.
 * @param companyMen [{ persona_id, nombre, neto }] total a pagar a cada uno.
 * @param aequora { aTransferir } lo que TM le transfiere si TM pagara a todos los Company Man; { fecha } del pago.
 */
export function movimientosCaja({ filas, companyMen, pagos, aequora, reembolsables, costos, cliente = 'cliente', grossupAequora = 0 }) {
  const mov = [];
  for (const f of filas) {
    const c = f.certificado;
    const importe = round2(Number(c?.hes_total ?? f.totales?.total ?? 0));
    if (!importe) continue;
    if (!c) { mov.push({ clave: 'cobro-curso', fecha: null, real: false, tipo: 'cobro', concepto: `Cobro ${cliente}`, ref: 'En curso (sin certificar)', quien: cliente, importe }); continue; }
    mov.push({ clave: `cobro-${c.id}`, fecha: c.cobro_fecha ?? c.cobro_estimado ?? null, real: !!c.cobro_fecha, tipo: 'cobro', concepto: `Cobro ${cliente}`, ref: `Cert. N.º ${c.numero}`, quien: cliente, importe });
  }
  let pagadosPorAequora = 0;
  for (const p of companyMen) {
    if (!p.neto) continue;
    const pg = pagoCM(pagos, p.persona_id);
    const porAequora = pg.por === 'aequora';
    if (porAequora) pagadosPorAequora = round2(pagadosPorAequora + p.neto);
    mov.push({
      clave: `cm-${p.persona_id}`, fecha: pg.fecha, real: !!pg.fecha, tipo: 'cm', concepto: `Company Man · ${p.nombre}`, ref: 'Todo el período',
      quien: PAGADORES[pg.por], importe: porAequora ? 0 : -p.neto, informativo: porAequora ? p.neto : null,
    });
  }
  const aTransferir = round2(aequora.aTransferir + pagadosPorAequora + grossupAequora);
  if (aTransferir) {
    mov.push({ clave: 'aequora', fecha: aequora.fecha ?? null, real: !!aequora.fecha, tipo: 'aequora', concepto: 'Transferencia a Aequoramarine', ref: pagadosPorAequora ? `incluye ${pagadosPorAequora.toLocaleString('es-AR', { minimumFractionDigits: 2 })} de Company Man que pagó Aequora` : 'Su parte del proyecto', quien: 'Terra Mare', importe: -aTransferir, editable: true });
  }
  for (const x of reembolsables ?? []) {
    if (x.importe_usd == null) continue;
    const deAequora = x.pagado_por === 'aequora';
    mov.push({ clave: `r-${x.id}`, fecha: x.fecha, real: true, tipo: 'gasto', concepto: `${x.proveedor ?? ''}${x.concepto ? ` · ${x.concepto}` : ''}`, ref: 'Reembolsable', quien: deAequora ? PAGADORES.aequora : 'Terra Mare', importe: deAequora ? 0 : -Number(x.importe_usd), informativo: deAequora ? Number(x.importe_usd) : null });
  }
  for (const c of costos ?? []) {
    if (c.importe_usd == null) continue;
    const deAequora = c.pagado_por === 'aequora';
    mov.push({ clave: `c-${c.id}`, fecha: c.fecha, real: true, tipo: 'gasto', concepto: `${c.concepto ?? ''}${c.proveedor ? ` · ${c.proveedor}` : ''}`, ref: 'Costo interno', quien: deAequora ? PAGADORES.aequora : 'Terra Mare', importe: deAequora ? 0 : -Number(c.importe_usd), informativo: deAequora ? Number(c.importe_usd) : null });
  }
  mov.sort((a, b) => (a.fecha == null) - (b.fecha == null) || (a.fecha && b.fecha ? a.fecha.localeCompare(b.fecha) || b.importe - a.importe : 0));
  let saldo = 0;
  return mov.map((m) => { saldo = round2(saldo + m.importe); return { ...m, saldo }; });
}

/** Totales: cobrado / a cobrar, pagado / a pagar (solo lo que sale de TM). */
export function totalesCaja(mov) {
  const ent = mov.filter((m) => m.importe > 0);
  const sal = mov.filter((m) => m.importe < 0);
  return {
    cobrado: sumar(ent.filter((m) => m.real), (m) => m.importe),
    aCobrar: sumar(ent.filter((m) => !m.real), (m) => m.importe),
    pagado: -sumar(sal.filter((m) => m.real), (m) => m.importe),
    aPagar: -sumar(sal.filter((m) => !m.real), (m) => m.importe),
  };
}

/** Curva día a día: ingresos y egresos acumulados para cada fecha entre la primera y la última con movimiento. */
export function curvaDiaria(mov, desde) {
  const fechados = mov.filter((m) => m.fecha && m.importe);
  if (!fechados.length) return [];
  const ini = [desde, ...fechados.map((m) => m.fecha)].filter(Boolean).sort()[0];
  const fin = fechados.map((m) => m.fecha).sort().at(-1);
  const porDia = new Map();
  for (const m of fechados) {
    const d = porDia.get(m.fecha) ?? { ent: 0, sal: 0 };
    if (m.importe > 0) d.ent += m.importe; else d.sal -= m.importe;
    porDia.set(m.fecha, d);
  }
  const out = [];
  let ent = 0; let sal = 0;
  for (let d = new Date(`${ini}T00:00:00Z`); d <= new Date(`${fin}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const f = d.toISOString().slice(0, 10);
    const x = porDia.get(f);
    if (x) { ent = round2(ent + x.ent); sal = round2(sal + x.sal); }
    out.push({ fecha: f, ent, sal, saldo: round2(ent - sal) });
  }
  return out;
}
