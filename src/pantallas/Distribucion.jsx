import { useMemo } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, mensajeError, monto } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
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

/** Detalle por persona y concepto, y la decisión de cómo se divide el grossing up. Solo para quien edita. */
export default function Distribucion({ ctx }) {
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const res = useMemo(() => cuadrosResultados(filas, ctx.tarifas, ctx.costos, ctx.reembolsables), [filas, ctx.tarifas, ctx.costos, ctx.reembolsables]);
  if (!ctx.parametros) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!filas.length) return <div className="vacio">Todavía no hay días ni comprobantes cargados.</div>;

  return (
    <>
      <PorPersona lineas={res.lineas} />
      <DivisionGrossup ctx={ctx} total={res.tm.grossup} />
      <p className="ayuda">Los resultados de Terra Mare, Aequoramarine y el total están en Resumen. La fecha de pago a cada Company Man se pone en Facturación del personal.</p>
    </>
  );
}
