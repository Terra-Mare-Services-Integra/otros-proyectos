import { useMemo } from 'react';
import { monto, nombreMes } from '../lib/formato.js';
import { facturacionPersonal } from '../lib/calculo/costos.js';
// Columnas de días: Mob y Demob van juntas (viajando).
const COLUMNAS = [['V', 'Mob / Demob (viajando)', ['mob', 'demob']], ['E', 'Offshore', ['offshore']], ['R', 'Overlap', ['overlap']], ['S', 'Standby', ['standby']]];
const diasDe = (porTipo, tipos) => tipos.reduce((a, t) => a + (porTipo[t] ?? 0), 0);
import { CATEGORIAS } from '../lib/calculo/certificacion.js';
import { sumar } from '../lib/calculo/fechas.js';

const CONDICION = { RI: 'Responsable Inscripto', monotributo: 'Monotributo', exterior: 'Del exterior' };

/** Cuánto le tiene que facturar cada Company Man a Terra Mare, mes por mes. Solo para quien edita. */
export default function FacturacionPersonal({ ctx }) {
  const { filas, errores } = useMemo(
    () => facturacionPersonal({ movimientos: ctx.movimientos, personal: ctx.personal, parametros: ctx.parametros, tope: ctx.hoy, ivaPct: Number(ctx.proyecto.datos?.iva_pct ?? 0.21) }),
    [ctx.movimientos, ctx.personal, ctx.parametros, ctx.hoy, ctx.proyecto.datos],
  );
  const personas = useMemo(() => {
    const orden = new Map(ctx.personal.map((p, i) => [p.id, i]));
    const g = new Map();
    for (const f of filas) {
      if (!g.has(f.persona_id)) g.set(f.persona_id, { ...f, meses: [] });
      g.get(f.persona_id).meses.push(f);
    }
    return [...g.values()]
      .map((p) => ({ ...p, meses: p.meses.sort((a, b) => b.mes.localeCompare(a.mes)) }))
      .sort((a, b) => Number(b.meses.some((m) => m.enCurso)) - Number(a.meses.some((m) => m.enCurso)) || (orden.get(a.persona_id) ?? 0) - (orden.get(b.persona_id) ?? 0));
  }, [filas, ctx.personal]);

  if (!ctx.parametros?.length) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!personas.length) return <div className="vacio">Todavía no hay días cargados.</div>;

  return (
    <section>
      {personas.map((p) => {
        const local = p.categoria === 'local';
        const ri = p.condicion_fiscal === 'RI';
        return (
          <div key={p.persona_id} className="grupo-reemb">
            <h3>{p.nombre} <span className="ayuda">{CATEGORIAS[p.categoria]} · {p.condicion_fiscal ? CONDICION[p.condicion_fiscal] : <span className="rojo">falta la condición fiscal</span>}</span></h3>
            <div className="tabla-scroll">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Mes</th>
                    {COLUMNAS.map(([l, n]) => <th key={l} className="num" title={n}>{l}</th>)}
                    <th className="num">Días</th>
                    <th className="num">A facturar a TM</th>
                    {!local && <><th className="num">Retención exterior</th><th className="num">Neto que cobra</th></>}
                    {ri && <><th className="num">IVA</th><th className="num">Total factura</th></>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {p.meses.map((m) => (
                    <tr key={m.mes}>
                      <td>{nombreMes(`${m.mes}-01`).replace(/^./, (l) => l.toUpperCase())}</td>
                      {COLUMNAS.map(([l, , t]) => <td key={l} className="num">{diasDe(m.porTipo, t) || ''}</td>)}
                      <td className="num">{m.dias}</td>
                      <td className="num fuerte">{monto(m.aFacturar)}</td>
                      {!local && <><td className="num">{monto(m.retencion)}</td><td className="num">{monto(m.neto)}</td></>}
                      {ri && <><td className="num">{monto(m.iva)}</td><td className="num">{monto(m.total)}</td></>}
                      <td className="ayuda">{m.enCurso ? `A la fecha; si sigue a bordo hasta fin de mes: ${m.diasProyectados} días, USD ${monto(m.aFacturarProyectado)}.` : ''}</td>
                    </tr>
                  ))}
                  <tr className="total">
                    <td>Total</td>
                    {COLUMNAS.map(([l, , t]) => <td key={l} className="num">{p.meses.reduce((a, m) => a + diasDe(m.porTipo, t), 0) || ''}</td>)}
                    <td className="num">{p.meses.reduce((a, m) => a + m.dias, 0)}</td>
                    <td className="num">{monto(sumar(p.meses, (m) => m.aFacturar))}</td>
                    {!local && <><td className="num">{monto(sumar(p.meses, (m) => m.retencion))}</td><td className="num">{monto(sumar(p.meses, (m) => m.neto))}</td></>}
                    {ri && <><td className="num">{monto(sumar(p.meses, (m) => m.iva))}</td><td className="num">{monto(sumar(p.meses, (m) => m.total))}</td></>}
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {errores.length > 0 && <ul className="alertas">{errores.map((e) => <li key={e} className="rojo">{e}</li>)}</ul>}
      <p className="ayuda">
        USD por mes calendario. Cada día de viaje o a bordo (V Mob/Demob, E Offshore, R Overlap, S Standby) se paga al neto diario de los parámetros de pago, sin importar cómo se le certifique al cliente.
        El extranjero factura con el gross-up y TM retiene la diferencia; el local Responsable Inscripto suma IVA; el monotributista factura el neto.
      </p>
    </section>
  );
}
