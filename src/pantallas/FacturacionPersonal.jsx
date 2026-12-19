import { useMemo } from 'react';
import { fecha, monto } from '../lib/formato.js';
import { facturacionPersonal, parametrosVigentes } from '../lib/calculo/costos.js';
import { CATEGORIAS } from '../lib/calculo/certificacion.js';
import { round2 } from '../lib/calculo/fechas.js';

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
    dias: suma('dias'), neto: suma('neto'), aFacturar: suma('aFacturar'), retencion: suma('retencion'), iva: suma('iva'), total: suma('total'),
    enCurso: meses.some((m) => m.enCurso),
    diasProyectados: meses.reduce((a, m) => a + (m.enCurso ? m.diasProyectados : m.dias), 0),
    aFacturarProyectado: round2(meses.reduce((a, m) => a + (m.enCurso ? m.aFacturarProyectado : m.aFacturar), 0)),
  };
}

/**
 * Recibo al estilo recibo de sueldo: datos arriba, conceptos en filas fijas con haberes y deducciones,
 * y el neto a cobrar al pie. Mismo ancho para todos.
 */
function Recibo({ m, p, emisor, proyecto, tarifa }) {
  const local = p.categoria === 'local';
  const ri = p.condicion_fiscal === 'RI';
  const texto = detalle(m);
  const haberes = round2(m.aFacturar + (ri ? m.iva : 0));
  const deducciones = local ? 0 : m.retencion;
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
        <colgroup><col className="rs-c-concepto" /><col className="rs-c-num" /><col className="rs-c-num" /><col className="rs-c-num" /><col className="rs-c-num" /></colgroup>
        <thead><tr><th>Concepto</th><th className="num">Cantidad</th><th className="num">Valor día</th><th className="num">Haberes</th><th className="num">Deducciones</th></tr></thead>
        <tbody>
          {CONCEPTOS.map(([t, n]) => {
            const cant = m.porTipo[t] ?? 0;
            return (
              <tr key={t} className={cant ? '' : 'apagado'}>
                <td>{n}</td><td className="num">{cant}</td><td className="num">{monto(tarifa(m, t, p.categoria))}</td>
                <td className="num">{monto(m.importePorTipo[t] ?? 0)}</td><td className="num" />
              </tr>
            );
          })}
          {ri && <tr><td>IVA 21 %</td><td /><td /><td className="num">{monto(m.iva)}</td><td /></tr>}
          {!local && <tr><td>Retención impuesto a beneficiarios del exterior (la ingresa TM)</td><td /><td /><td /><td className="num">{monto(m.retencion)}</td></tr>}
        </tbody>
        <tfoot>
          <tr className="rs-subtotal"><td>Totales</td><td className="num">{m.dias}</td><td /><td className="num">{monto(haberes)}</td><td className="num">{deducciones ? monto(deducciones) : ''}</td></tr>
        </tfoot>
      </table>
      <div className="rs-pie">
        <div className="rs-linea"><span>Factura a Terra Mare</span><strong>USD {monto(ri ? m.total : m.aFacturar)}</strong></div>
        <div className="rs-neto"><span>Neto a cobrar</span><strong>USD {monto(round2(haberes - deducciones))}</strong></div>
      </div>
      <div className="rs-concepto">
        <span><span className="ayuda">En concepto de:</span> {texto}</span>
        <button type="button" className="chico terciario" onClick={() => copiar(texto)}>Copiar</button>
      </div>
      {m.enCurso && <p className="ayuda">Sigue a bordo: es a la fecha. Si sigue hasta fin de mes: {m.diasProyectados} días, USD {monto(m.aFacturarProyectado)}.</p>}
    </article>
  );
}

/** Cuánto le tiene que facturar cada Company Man a Terra Mare: un recibo por persona por todo el período, conceptos en filas fijas. Solo para quien edita. */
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
      g.get(f.persona_id).meses.push({ ...f, nombreProyecto: ctx.proyecto.nombre });
    }
    return [...g.values()]
      .map((p) => ({ ...p, meses: [unir(p.meses.filter((m) => m.dias > 0))].filter(Boolean) }))
      .filter((p) => p.meses.length)
      .sort((a, b) => Number(b.meses.some((m) => m.enCurso)) - Number(a.meses.some((m) => m.enCurso)) || (orden.get(a.persona_id) ?? 0) - (orden.get(b.persona_id) ?? 0));
  }, [filas, ctx.personal, ctx.proyecto.nombre]);

  // Tarifa por día de un concepto en un mes, aunque no se haya dado (para la fila fija).
  const tarifa = (m, tipo, categoria) => {
    if (m.tarifaPorTipo[tipo] != null) return m.tarifaPorTipo[tipo];
    const par = parametrosVigentes(ctx.parametros, m.desde ?? ctx.hoy);
    if (!par) return null;
    return round2(Number(par.neto_dia) * (categoria === 'extranjero' ? 1 + Number(par.grossup_extranjero) : 1));
  };

  if (!ctx.parametros?.length) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!personas.length) return <div className="vacio">Todavía no hay días cargados.</div>;

  return (
    <section>
      <div className="recibos-sueldo">
        {personas.map((p) => <Recibo key={p.persona_id} m={p.meses[0]} p={p} emisor={ctx.proyecto.datos?.emisor || 'Terra Mare'} proyecto={ctx.proyecto.nombre} tarifa={tarifa} />)}
      </div>
      {errores.length > 0 && <ul className="alertas">{errores.map((e) => <li key={e} className="rojo">{e}</li>)}</ul>}
      <p className="ayuda">
        USD por todo el período trabajado. Cada día de viaje o a bordo se paga a la tarifa diaria de los parámetros de pago, sin importar cómo se le certifique al cliente.
        El extranjero factura con el gross-up y TM retiene la diferencia; el local Responsable Inscripto suma IVA; el monotributista factura el neto.
      </p>
    </section>
  );
}
