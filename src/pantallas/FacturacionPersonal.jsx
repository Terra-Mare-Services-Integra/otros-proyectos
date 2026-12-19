import { useMemo } from 'react';
import { fecha, mensajeError, monto } from '../lib/formato.js';
import { supabase } from '../lib/supabase.js';
import { PAGADORES, pagoCM } from '../lib/calculo/caja.js';
import { facturacionPersonal, parametrosVigentes, tarifaCM } from '../lib/calculo/costos.js';
import { CATEGORIAS } from '../lib/calculo/certificacion.js';
import { round2 } from '../lib/calculo/fechas.js';
import { guardarEnDisco } from '../lib/archivos.js';

const CONDICION = { RI: 'Responsable Inscripto', monotributo: 'Monotributo', exterior: 'Del exterior' };

// Filas fijas del recibo, siempre en el mismo lugar aunque el concepto no se haya dado en el mes.
const CONCEPTOS = [
  ['mob', 'Mob (viaje de ida)'],
  ['offshore', 'Embarque (Offshore)'],
  ['overlap', 'Solapamiento (Overlap)'],
  ['demob', 'Demob (viaje de vuelta)'],
  ['standby', 'Standby / Delay'],
];

const detalle = (m) => `Servicio de Company Man – ${m.nombreProyecto} – del ${fecha(m.desde)} al ${fecha(m.hasta)} (${m.dias} día${m.dias === 1 ? '' : 's'})`;

async function copiar(t) {
  try { await navigator.clipboard.writeText(t); } catch { window.prompt('Copiá el texto:', t); }
}

/** Junta los meses de una persona en un solo recibo (todo el período trabajado). */
function unir(meses) {
  if (!meses.length) return null;
  const suma = (k) => round2(meses.reduce((a, m) => a + Number(m[k] ?? 0), 0));
  const porClave = (k) => meses.reduce((o, m) => { for (const [t, v] of Object.entries(m[k])) o[t] = round2((o[t] ?? 0) + v); return o; }, {});
  const ultimo = [...meses].sort((a, b) => a.mes.localeCompare(b.mes)).at(-1);
  return {
    ...ultimo,
    mes: 'todo',
    desde: meses.map((m) => m.desde).filter(Boolean).sort()[0],
    hasta: meses.map((m) => m.hasta).filter(Boolean).sort().at(-1),
    porTipo: porClave('porTipo'), importePorTipo: porClave('importePorTipo'), tarifaPorTipo: Object.assign({}, ...meses.map((m) => m.tarifaPorTipo)),
    dias: suma('dias'), neto: suma('neto'), aFacturar: suma('aFacturar'), grossup: suma('grossup'), iva: suma('iva'), total: suma('total'),
    enCurso: meses.some((m) => m.enCurso),
    diasProyectados: meses.reduce((a, m) => a + (m.enCurso ? m.diasProyectados : m.dias), 0),
    aFacturarProyectado: round2(meses.reduce((a, m) => a + (m.enCurso ? m.aFacturarProyectado : m.aFacturar), 0)),
  };
}

/** Descarga la liquidación como proforma en PDF. */
async function bajarProforma({ m, p, emisor, emisorCuit, proyecto, tarifa, hoy, ivaPct }) {
  const { pdfLiquidacion } = await import('../lib/salidas/liquidacion.js');
  const ri = p.condicion_fiscal === 'RI';
  const bytes = await pdfLiquidacion({
    emisor, emisorCuit, proyecto, fechaEmision: hoy, nombre: p.nombre, identificacion: p.identificacion,
    categoria: CATEGORIAS[p.categoria], condicion: p.condicion_fiscal ? CONDICION[p.condicion_fiscal] : '',
    desde: m.desde, hasta: m.hasta, dias: m.dias, concepto: detalle(m),
    conceptos: CONCEPTOS.map(([t, n]) => ({ nombre: n, cantidad: m.porTipo[t] ?? 0, tarifa: tarifa(m, t), importe: m.importePorTipo[t] ?? 0 })),
    subtotal: m.aFacturar, iva: ri ? m.iva : 0, ivaPct, total: ri ? m.total : m.aFacturar,
    notas: m.enCurso ? [`Sigue a bordo: liquidación al ${hoy.split('-').reverse().join('/')}.`] : [],
  });
  const nombre = `Proforma ${p.nombre} ${m.desde} al ${m.hasta}.pdf`.replace(/[^\w .-]+/g, '_');
  guardarEnDisco(new Blob([bytes], { type: 'application/pdf' }), nombre);
}

/**
 * Recibo al estilo recibo de sueldo: datos arriba, conceptos en filas fijas con haberes y deducciones,
 * y el neto a cobrar al pie. Mismo ancho para todos.
 */
function Recibo({ m, p, emisor, emisorCuit, proyecto, tarifa, hoy, ivaPct, pagado, onPagado }) {
  const ri = p.condicion_fiscal === 'RI';
  const texto = detalle(m);
  const total = round2(m.aFacturar + (ri ? m.iva : 0));
  return (
    <article className="recibo-sueldo">
      <header className="rs-cabecera">
        <div>
          <div className="rs-titulo">Liquidación de Company Man</div>
          <div className="ayuda">{proyecto}</div>
        </div>
        <div className="rs-emisor">{emisor}</div>
      </header>
      <dl className="rs-datos">
        <div><dt>Company Man</dt><dd className="fuerte">{p.nombre}</dd></div>
        <div><dt>CUIT / ID</dt><dd>{p.identificacion || '—'}</dd></div>
        <div><dt>Categoría</dt><dd>{CATEGORIAS[p.categoria]}</dd></div>
        <div><dt>Condición fiscal</dt><dd>{p.condicion_fiscal ? CONDICION[p.condicion_fiscal] : <span className="rojo">falta</span>}</dd></div>
        <div><dt>Período</dt><dd>{fecha(m.desde)} al {fecha(m.hasta)}</dd></div>
        <div><dt>Días</dt><dd>{m.dias}</dd></div>
      </dl>
      <table className="rs-tabla">
        <colgroup><col className="rs-c-concepto" /><col className="rs-c-num" /><col className="rs-c-num" /><col className="rs-c-num" /></colgroup>
        <thead><tr><th>Concepto</th><th className="num">Cantidad</th><th className="num">Valor día</th><th className="num">Importe</th></tr></thead>
        <tbody>
          {CONCEPTOS.map(([t, n]) => {
            const cant = m.porTipo[t] ?? 0;
            return (
              <tr key={t} className={cant ? '' : 'apagado'}>
                <td>{n}</td><td className="num">{cant}</td><td className="num">{monto(tarifa(m, t))}</td>
                <td className="num">{monto(m.importePorTipo[t] ?? 0)}</td>
              </tr>
            );
          })}
          {ri && <tr><td>IVA 21 %</td><td /><td /><td className="num">{monto(m.iva)}</td></tr>}
        </tbody>
        <tfoot>
          <tr className="rs-subtotal"><td>Totales</td><td className="num">{m.dias}</td><td /><td className="num">{monto(total)}</td></tr>
        </tfoot>
      </table>
      <div className="rs-pie">
        <div className="rs-neto"><span>Factura a Terra Mare</span><strong>USD {monto(total)}</strong></div>
      </div>
      <div className="rs-concepto">
        <span><span className="ayuda">En concepto de:</span> {texto}</span>
        <span className="fila-botones" style={{ marginTop: 0 }}>
          <button type="button" className="chico terciario" onClick={() => copiar(texto)}>Copiar</button>
          <button type="button" className="chico" onClick={() => bajarProforma({ m, p, emisor, emisorCuit, proyecto, tarifa, hoy, ivaPct }).catch((e) => alert(`No se pudo generar: ${e.message}`))}>Proforma PDF</button>
        </span>
      </div>
      {onPagado && (
        <div className="rs-pagado">
          <label>Pagado por
            <select value={pagado.por} onChange={(e) => onPagado({ ...pagado, por: e.target.value })}>
              {Object.entries(PAGADORES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </label>
          <label>Pagado el
            <input type="date" defaultValue={pagado.fecha ?? ''} key={pagado.fecha ?? ''} onBlur={(e) => onPagado({ ...pagado, fecha: e.target.value || null })} />
          </label>
          {!pagado.fecha && <span className="chip alerta">Pendiente</span>}
        </div>
      )}
      {m.enCurso && <p className="ayuda">Sigue a bordo: es a la fecha. Si sigue hasta fin de mes: {m.diasProyectados} días, USD {monto(m.aFacturarProyectado)}.</p>}
    </article>
  );
}

/** Cuánto le tiene que facturar cada Company Man a Terra Mare: un recibo por persona por todo el período, conceptos en filas fijas. Solo para quien edita. */
export default function FacturacionPersonal({ ctx, conPago = true }) {
  const pagos = ctx.proyecto.datos?.pagos_cm ?? {};
  async function guardarPago(personaId, f) {
    const antes = pagoCM(pagos, personaId);
    if (antes.fecha === f.fecha && antes.por === f.por) return;
    try {
      const datos = { ...(ctx.proyecto.datos ?? {}), pagos_cm: { ...pagos, [personaId]: f } };
      const r = await supabase.from('op_proyectos').update({ datos }).eq('id', ctx.proyecto.id);
      if (r.error) throw r.error;
      await ctx.recargar('proyecto');
    } catch (e) {
      alert(`No se pudo guardar: ${mensajeError(e)}`);
    }
  }
  const { filas, errores } = useMemo(
    () => facturacionPersonal({ movimientos: ctx.movimientos, personal: ctx.personal, parametros: ctx.parametros, tope: ctx.hoy, ivaPct: Number(ctx.proyecto.datos?.iva_pct ?? 0.21) }),
    [ctx.movimientos, ctx.personal, ctx.parametros, ctx.hoy, ctx.proyecto.datos],
  );
  const personas = useMemo(() => {
    const orden = new Map(ctx.personal.map((p, i) => [p.id, i]));
    const g = new Map();
    for (const f of filas) {
      if (!g.has(f.persona_id)) g.set(f.persona_id, { ...f, meses: [] });
      g.get(f.persona_id).meses.push({ ...f, nombreProyecto: ctx.proyecto.nombre });
    }
    return [...g.values()]
      .map((p) => ({ ...p, meses: [unir(p.meses.filter((m) => m.dias > 0))].filter(Boolean) }))
      .filter((p) => p.meses.length)
      .sort((a, b) => Number(b.meses.some((m) => m.enCurso)) - Number(a.meses.some((m) => m.enCurso)) || (orden.get(a.persona_id) ?? 0) - (orden.get(b.persona_id) ?? 0));
  }, [filas, ctx.personal, ctx.proyecto.nombre]);

  // Tarifa por día de un concepto en un mes, aunque no se haya dado (para la fila fija).
  const tarifa = (m, tipo) => {
    if (m.tarifaPorTipo[tipo] != null) return m.tarifaPorTipo[tipo];
    const par = parametrosVigentes(ctx.parametros, m.desde ?? ctx.hoy, m.persona_id);
    return par ? tarifaCM(par, tipo) : null;
  };

  if (!ctx.parametros?.length) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!personas.length) return <div className="vacio">Todavía no hay días cargados.</div>;

  return (
    <section>
      <div className="recibos-sueldo">
        {personas.map((p) => <Recibo key={p.persona_id} m={p.meses[0]} p={p} emisor={ctx.proyecto.datos?.emisor || 'Terra Mare Services SA'} emisorCuit={ctx.proyecto.datos?.emisor_cuit ?? ''} proyecto={ctx.proyecto.nombre} tarifa={tarifa} hoy={ctx.hoy} ivaPct={Number(ctx.proyecto.datos?.iva_pct ?? 0.21)} pagado={pagoCM(pagos, p.persona_id)} onPagado={conPago && ctx.editor ? (f) => guardarPago(p.persona_id, f) : null} />)}
      </div>
      {errores.length > 0 && <ul className="alertas">{errores.map((e) => <li key={e} className="rojo">{e}</li>)}</ul>}
      <p className="ayuda">
        USD por todo el período trabajado. Cada día se paga a la tarifa del Company Man para ese concepto (Configuración → Parámetros de pago), igual para local y extranjero
        y sin importar cómo se le certifique al cliente. El Responsable Inscripto suma IVA. El grossing up de los extranjeros es un costo de TM y no va en la factura.
      </p>
    </section>
  );
}
