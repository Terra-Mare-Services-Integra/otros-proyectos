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

/** Recibo: lo que el Company Man tiene que facturarle a TM. */
function Recibo({ m, ri, local }) {
  const texto = detalle(m);
  return (
    <div className="recibo">
      <div className="recibo-mes">Del {fecha(m.desde)} al {fecha(m.hasta)}</div>
      <div className="recibo-concepto">En concepto de: {texto}</div>
      <dl>
        <dt>A facturar a TM</dt><dd className="fuerte">USD {monto(m.aFacturar)}</dd>
        {!local && <><dt>Retención exterior</dt><dd>USD {monto(m.retencion)}</dd><dt>Neto que cobra</dt><dd>USD {monto(m.neto)}</dd></>}
        {ri && <><dt>IVA</dt><dd>USD {monto(m.iva)}</dd><dt>Total factura</dt><dd className="fuerte">USD {monto(m.total)}</dd></>}
      </dl>
      {m.enCurso && <p className="ayuda">Sigue a bordo: esto es a la fecha. Si sigue hasta fin de mes: {m.diasProyectados} días, USD {monto(m.aFacturarProyectado)}.</p>}
      <button type="button" className="chico terciario" onClick={() => copiar(texto)}>Copiar concepto</button>
    </div>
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
      {personas.map((p) => {
        const local = p.categoria === 'local';
        const ri = p.condicion_fiscal === 'RI';
        const totales = [
          ['aFacturar', 'Total a facturar a TM', 'total'],
          ...(!local ? [['retencion', 'Retención exterior (TM la retiene)', ''], ['neto', 'Neto que cobra', 'fuerte']] : []),
          ...(ri ? [['iva', 'IVA', ''], ['total', 'Total de la factura', 'fuerte']] : []),
        ];
        return (
          <div key={p.persona_id} className="grupo-reemb">
            <h3>{p.nombre} <span className="ayuda">{CATEGORIAS[p.categoria]} · {p.condicion_fiscal ? CONDICION[p.condicion_fiscal] : <span className="rojo">falta la condición fiscal</span>}{p.identificacion ? ` · ${p.identificacion}` : ''}</span></h3>
            <div className="recibos">
              {p.meses.map((m) => <Recibo key={m.mes} m={m} ri={ri} local={local} />)}
            </div>
            <div className="tabla-scroll">
              <table className="tabla recibo-tabla">
                <thead>
                  <tr>
                    <th rowSpan={2}>Concepto</th>
                    {p.meses.map((m) => (
                      <th key={m.mes} colSpan={3} className="col-mes">
                        Del {fecha(m.desde)} al {fecha(m.hasta)}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {p.meses.map((m) => [
                      <th key={`${m.mes}c`} className="num col-mes">Cant.</th>,
                      <th key={`${m.mes}t`} className="num">Tarifa</th>,
                      <th key={`${m.mes}i`} className="num">Importe</th>,
                    ])}
                  </tr>
                </thead>
                <tbody>
                  {CONCEPTOS.map(([t, n]) => (
                    <tr key={t}>
                      <td>{n}</td>
                      {p.meses.map((m) => {
                        const cant = m.porTipo[t] ?? 0;
                        return [
                          <td key={`${m.mes}c`} className={`num col-mes ${cant ? '' : 'apagado'}`}>{cant}</td>,
                          <td key={`${m.mes}t`} className={`num ${cant ? '' : 'apagado'}`}>{monto(tarifa(m, t, p.categoria))}</td>,
                          <td key={`${m.mes}i`} className={`num ${cant ? '' : 'apagado'}`}>{monto(m.importePorTipo[t] ?? 0)}</td>,
                        ];
                      })}
                    </tr>
                  ))}
                  <tr className="subtotal">
                    <td>Días</td>
                    {p.meses.map((m) => [<td key={`${m.mes}c`} className="num col-mes">{m.dias}</td>, <td key={`${m.mes}t`} />, <td key={`${m.mes}i`} />])}
                  </tr>
                  {totales.map(([k, n, estilo]) => (
                    <tr key={k} className={estilo}>
                      <td>{n}</td>
                      {p.meses.map((m) => [<td key={`${m.mes}c`} className="col-mes" />, <td key={`${m.mes}t`} />, <td key={`${m.mes}i`} className="num">{monto(m[k])}</td>])}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {errores.length > 0 && <ul className="alertas">{errores.map((e) => <li key={e} className="rojo">{e}</li>)}</ul>}
      <p className="ayuda">
        USD por todo el período trabajado. Cada día de viaje o a bordo se paga a la tarifa diaria de los parámetros de pago, sin importar cómo se le certifique al cliente.
        El extranjero factura con el gross-up y TM retiene la diferencia; el local Responsable Inscripto suma IVA; el monotributista factura el neto.
      </p>
    </section>
  );
}
