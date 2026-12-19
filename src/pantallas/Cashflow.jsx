import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError, monto } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
import { cashflow } from '../lib/calculo/repartija.js';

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

  if (!ctx.parametros) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!filas.length) return <div className="vacio">Todavía no hay días ni comprobantes cargados.</div>;

  return (
    <>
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
