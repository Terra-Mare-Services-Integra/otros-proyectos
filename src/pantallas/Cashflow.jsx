import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError, monto } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
import { cashflow } from '../lib/calculo/repartija.js';
import { CONCEPTO_NOMBRE, cuadrosResultados } from '../lib/calculo/resultados.js';

const COLS = [
  ['dias', 'Días', 'cant'], ['facturado', 'Facturado VMOS'], ['aequora', 'Tarifa Aequora'],
  ['cm', 'Company Man'], ['transferencia', 'Transferencia Aequora'], ['margenTM', 'Margen TM'], ['grossup', 'Grossing up (a dividir)'],
];
const suma = (filas, k) => Math.round(filas.reduce((a, f) => a + Number(f[k] ?? 0), 0) * 100) / 100;

/** Todo lo certificado (y lo en curso) abierto por persona y concepto. */
function PorPersona({ lineas }) {
  const personas = [...new Set(lineas.map((l) => l.persona_id))];
  const celda = (k, v, tipo) => <td key={k} className={`num ${['margenTM', 'grossup'].includes(k) ? 'fuerte' : ''}`}>{tipo === 'cant' ? v : monto(v)}</td>;
  return (
    <section>
      <h3>Por persona y concepto (USD, todo el proyecto)</h3>
      <div className="tabla-scroll">
        <table className="tabla">
          <thead><tr><th>Company Man</th><th>Concepto</th>{COLS.map(([k, n]) => <th key={k} className="num">{n}</th>)}</tr></thead>
          <tbody>
            {personas.map((pid) => {
              const filas = lineas.filter((l) => l.persona_id === pid);
              return [
                ...filas.map((l, i) => (
                  <tr key={`${pid}${l.concepto}`}>
                    <td>{i === 0 ? <>{l.persona}<div className="ayuda">{l.categoria === 'extranjero' ? 'Extranjero' : 'Local'}</div></> : ''}</td>
                    <td>{CONCEPTO_NOMBRE[l.concepto] ?? l.concepto}</td>
                    {COLS.map(([k, , t]) => celda(k, l[k], t))}
                  </tr>
                )),
                <tr key={`${pid}-sub`} className="subtotal"><td /><td>Subtotal</td>{COLS.map(([k, , t]) => celda(k, suma(filas, k), t))}</tr>,
              ];
            })}
            <tr className="total"><td>Total</td><td />{COLS.map(([k, , t]) => celda(k, suma(lineas, k), t))}</tr>
          </tbody>
        </table>
      </div>
      <p className="ayuda">Facturado VMOS = días × tarifa al cliente = tarifa Aequora + margen TM + grossing up. Tarifa Aequora = Company Man + transferencia a Aequora. Grossing up = lo que VMOS paga de más por los extranjeros sobre la tarifa local: queda entero para dividir.</p>
    </section>
  );
}

function Cuadro({ titulo, filas }) {
  return (
    <div className="cuadro-res">
      <h4>{titulo}</h4>
      <table className="tabla repartija">
        <tbody>
          {filas.filter(Boolean).map(([n, v, estilo]) => <tr key={n} className={estilo ?? ''}><td>{n}</td><td className="num">{monto(v)}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** Decisión: qué parte del grossing up queda para TM (el resto es de Aequoramarine). Se guarda en el proyecto. */
function DivisionGrossup({ ctx, total }) {
  const pct = ctx.proyecto.datos?.grossup_tm_pct;
  const definido = pct != null && pct !== '';
  async function guardar(texto) {
    const v = texto.trim() === '' ? null : aNumero(texto);
    if (v != null && (v < 0 || v > 100)) { alert('Tiene que ser un porcentaje entre 0 y 100.'); return; }
    if (v === (definido ? Number(pct) : null)) return;
    try {
      const r = await supabase.from('op_proyectos').update({ datos: { ...(ctx.proyecto.datos ?? {}), grossup_tm_pct: v } }).eq('id', ctx.proyecto.id);
      if (r.error) throw r.error;
      await ctx.recargar('proyecto');
    } catch (e) {
      alert(`No se pudo guardar: ${mensajeError(e)}`);
    }
  }
  const tm = definido ? Math.round(total * Number(pct)) / 100 : null;
  return (
    <section>
      <h3>División del grossing up</h3>
      <div className="division-gu">
        <div>A dividir<div className="kpi-tm-valor">USD {monto(total)}</div></div>
        <label>Terra Mare %
          <input key={String(pct)} className="celda num" style={{ width: 80 }} inputMode="decimal" defaultValue={definido ? String(pct).replace('.', ',') : ''} placeholder="a definir"
            onBlur={(e) => guardar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        <div>Terra Mare<div className="kpi-tm-valor">{definido ? monto(tm) : '—'}</div></div>
        <div>Aequoramarine{definido && ` (${Math.round((100 - Number(pct)) * 100) / 100} %)`}<div className="kpi-tm-valor">{definido ? monto(Math.round((total - tm) * 100) / 100) : '—'}</div></div>
      </div>
    </section>
  );
}

/** Cuadros de resultados de Aequora y TM. */
function Resultados({ aequora: a, tm, pct }) {
  const definido = pct != null && pct !== '';
  const guTM = definido ? Math.round(tm.grossup * Number(pct)) / 100 : 0;
  const guAq = definido ? Math.round((tm.grossup - guTM) * 100) / 100 : 0;
  return (
    <section>
      <h3>Resultados (USD, todo el proyecto)</h3>
      <div className="cuadros-res">
        <Cuadro titulo="Aequoramarine" filas={[
          ['Tarifa Aequora por los días', a.tarifa],
          ['− Company Man (los paga TM por cuenta de Aequora)', -a.cm],
          ['= Transferencia por los días', a.transferenciaDias, 'subtotal'],
          a.ajustes ? ['± Costos y reembolsables entre empresas', a.ajustes] : null,
          ['A transferir a Aequora', a.aTransferir, 'subtotal'],
          a.gastosPropios ? ['− Gastos que pagó Aequora', -a.gastosPropios] : null,
          definido ? ['+ Parte del grossing up', guAq] : null,
          ['Resultado Aequora', Math.round((a.resultado + guAq) * 100) / 100, 'total'],
        ]} />
        <Cuadro titulo="Terra Mare" filas={[
          ['Margen por los días (sin grossing up)', tm.margenDias],
          ['+ Fee de reembolsables', tm.fee],
          tm.hes ? ['± Ajuste por la HES', tm.hes] : null,
          tm.otros ? ['− Costos internos de TM (netos de recuperos)', tm.otros] : null,
          definido ? ['+ Parte del grossing up', guTM] : null,
          ['Resultado TM', Math.round((tm.resultado + guTM) * 100) / 100, 'total'],
        ]} />
      </div>
    </section>
  );
}


function Pago({ ctx, m }) {
  const p = m.pago;
  const [f, setF] = useState(() => ({ importe: p?.importe_usd != null ? String(p.importe_usd).replace('.', ',') : '', fecha_estimada: p?.fecha_estimada ?? '', fecha_pago: p?.fecha_pago ?? '' }));
  const [guardando, setGuardando] = useState(false);
  const cambiado = f.importe !== (p?.importe_usd != null ? String(p.importe_usd).replace('.', ',') : '') || f.fecha_estimada !== (p?.fecha_estimada ?? '') || f.fecha_pago !== (p?.fecha_pago ?? '');

  async function guardar() {
    setGuardando(true);
    try {
      const importe = f.importe.trim() ? aNumero(f.importe) : null;
      if (f.importe.trim() && importe == null) throw new Error('El importe no es un número.');
      const fila = { importe_usd: importe, fecha_estimada: f.fecha_estimada || null, fecha_pago: f.fecha_pago || null };
      const r = p
        ? await supabase.from('op_pagos').update(fila).eq('id', p.id)
        : await supabase.from('op_pagos').insert({ ...fila, proyecto_id: ctx.proyecto.id, certificado_id: m.certificado.id, beneficiario: m.tipo, persona_id: m.persona_id });
      if (r.error) throw r.error;
      await ctx.recargar('pagos');
    } catch (e) {
      alert(`No se pudo guardar el pago: ${mensajeError(e)}`);
    } finally {
      setGuardando(false);
    }
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <tr className={m.real ? '' : 'apagada'}>
      <td>{m.ref}</td>
      <td>{m.concepto}</td>
      <td className="num">{monto(-m.calculado)}</td>
      <td><input className="corto-monto num" inputMode="decimal" placeholder={monto(-m.calculado)} value={f.importe} onChange={set('importe')} disabled={!ctx.editor} /></td>
      <td><input type="date" value={f.fecha_estimada} onChange={set('fecha_estimada')} disabled={!ctx.editor} /></td>
      <td><input type="date" value={f.fecha_pago} onChange={set('fecha_pago')} disabled={!ctx.editor} /></td>
      <td>{ctx.editor && cambiado && <button className="chico" disabled={guardando} onClick={guardar}>{guardando ? '…' : 'Guardar'}</button>}</td>
    </tr>
  );
}

/** Pagos a Company Man y Aequora, y cashflow interno de TM. Solo para quien edita (la repartija está en Resumen). */
export default function Cashflow({ ctx }) {
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const movs = useMemo(() => cashflow({ filas, costos: ctx.costos, reembolsables: ctx.reembolsables, pagos: ctx.pagos, cliente: ctx.proyecto.cliente || 'del cliente' }), [filas, ctx.costos, ctx.reembolsables, ctx.pagos, ctx.proyecto.cliente]);
  const pagables = movs.filter((m) => m.certificado && ['persona', 'retencion', 'aequora'].includes(m.tipo))
    .sort((a, b) => b.certificado.numero - a.certificado.numero);

  const res = useMemo(() => cuadrosResultados(filas, ctx.tarifas, ctx.costos, ctx.reembolsables), [filas, ctx.tarifas, ctx.costos, ctx.reembolsables]);
  if (!ctx.parametros) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!filas.length) return <div className="vacio">Todavía no hay días ni comprobantes cargados.</div>;

  return (
    <>
      <PorPersona lineas={res.lineas} />
      <DivisionGrossup ctx={ctx} total={res.tm.grossup} />
      <Resultados aequora={res.aequora} tm={res.tm} pct={ctx.proyecto.datos?.grossup_tm_pct} />
      <section>
        <h3>Pagos a Company Man y Aequora</h3>
        {!pagables.length ? <div className="vacio">Se arman al guardar el primer certificado.</div> : (
          <div className="tabla-scroll">
            <table className="tabla">
              <thead><tr><th>Certificado</th><th>Pago</th><th className="num">Calculado</th><th>Importe (si difiere)</th><th>Fecha estimada</th><th>Pagado el</th><th /></tr></thead>
              <tbody>{pagables.map((m) => <Pago key={m.clave} ctx={ctx} m={m} />)}</tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h3>Cashflow de Terra Mare</h3>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Concepto</th><th>Ref.</th><th className="num">Entra</th><th className="num">Sale</th><th className="num">Saldo</th></tr></thead>
            <tbody>
              {movs.map((m) => (
                <tr key={m.clave} className={m.real ? '' : 'apagada'}>
                  <td>{m.fecha ? fecha(m.fecha) : <span className="ayuda">sin fecha</span>}{m.fecha && !m.real && <div className="ayuda">estimada</div>}</td>
                  <td>{m.concepto}</td>
                  <td>{m.ref}</td>
                  <td className="num">{m.importe > 0 ? monto(m.importe) : ''}</td>
                  <td className="num">{m.importe < 0 ? monto(-m.importe) : ''}</td>
                  <td className={`num fuerte ${m.saldo < 0 ? 'rojo' : ''}`}>{monto(m.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ayuda">USD sin IVA. En gris lo estimado (cobro según vencimiento y día de pago del cliente; pagos con fecha estimada o sin fecha). Reembolsables y costos van en la fecha de su comprobante.</p>
      </section>
    </>
  );
}
