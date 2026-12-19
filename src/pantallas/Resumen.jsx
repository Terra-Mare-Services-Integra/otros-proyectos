import { useMemo, useState } from 'react';
import { monto, nombreMes } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
import { resultadoAequora, resultadoTM, resultadoTotal } from '../lib/calculo/resultados.js';

const nombreFila = (f) => (f.certificado ? `Cert. N.º ${f.certificado.numero}` : 'En curso');
const mayuscula = (t) => t.replace(/^./, (l) => l.toUpperCase());

// Estado de lo trabajado: cada certificado según su estado; el borrador y lo no certificado van "en curso".
const ESTADOS_COBRO = [
  ['curso', 'En curso', 'Días y gastos sin certificar o en borrador'],
  ['aprobacion', 'Certificado, esperando aprobación', 'Presentado o con HES, sin facturar'],
  ['facturado', 'Facturado', 'Facturado, sin cobrar'],
  ['cobrado', 'Cobrado', ''],
];
function grupoDe(f) {
  const e = f.certificado?.estado;
  if (!f.certificado || e === 'borrador') return 'curso';
  if (e === 'cobrado' || f.certificado.cobro_fecha) return 'cobrado';
  if (e === 'facturado') return 'facturado';
  return 'aprobacion';
}
const importeDe = (f) => Number(f.certificado?.hes_total ?? f.totales?.total ?? 0);

function EstadoCobro({ filas }) {
  const total = filas.reduce((a, f) => a + importeDe(f), 0);
  const grupos = ESTADOS_COBRO.map(([k, n, ayuda]) => {
    const v = filas.filter((f) => grupoDe(f) === k).reduce((a, f) => a + importeDe(f), 0);
    return { k, n, ayuda, v, pct: total ? v / total : 0 };
  });
  return (
    <section>
      <h3>Estado del proyecto (USD {monto(total)} sin IVA)</h3>
      <div className="barra-estados">
        {grupos.filter((g) => g.v > 0).map((g) => <div key={g.k} className={`seg-${g.k}`} style={{ flexGrow: g.v }} title={`${g.n}: ${monto(g.v)}`} />)}
      </div>
      <div className="kpis-tm">
        {grupos.map((g) => (
          <div key={g.k} className={`kpi-tm estado-${g.k}`}>
            <div className="kpi-tm-nombre"><span className={`punto seg-${g.k}`} />{g.n}</div>
            <div className="kpi-tm-valor">{monto(g.v)}</div>
            <div className="ayuda">{Math.round(g.pct * 1000) / 10} %{g.ayuda ? ` · ${g.ayuda}` : ''}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Cinco tarjetas con el total y la misma apertura por mes. `negativos` = claves que se muestran restando. */
function Slide({ titulo, lineas, res, negativos }) {
  const cols = [...res.columnas].reverse();
  const valor = (k, c) => (negativos.includes(k) ? -c[k] || 0 : c[k]);
  return (
    <>
      <section>
        <h3>{titulo} (USD, todo el proyecto)</h3>
        <div className="kpis-tm">
          {lineas.map(([k, n, ayuda]) => (
            <div key={k} className={`kpi-tm ${k === 'resultado' ? 'kpi-resultado' : ''}`}>
              <div className="kpi-tm-nombre">{n}</div>
              <div className="kpi-tm-valor">{monto(valor(k, res.total))}</div>
              <div className="ayuda">{ayuda}</div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3>{titulo} por mes</h3>
        <div className="tabla-scroll">
          <table className="tabla repartija">
            <thead>
              <tr>
                <th />
                {cols.map((c) => <th key={c.fila.clave} className="num">{mayuscula(nombreMes(c.fila.hasta))}<div className="ayuda">{nombreFila(c.fila)}</div></th>)}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map(([k, n]) => (
                <tr key={k} className={k === 'resultado' ? 'total' : ''}>
                  <td>{n}</td>
                  {cols.map((c) => <td key={c.fila.clave} className="num">{monto(valor(k, c))}</td>)}
                  <td className="num fuerte">{monto(valor(k, res.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** Resumen para management: estado del proyecto y el resultado de Terra Mare y de Aequoramarine en 5 líneas. */
export default function Resumen({ ctx }) {
  const [vista, setVista] = useState('tm');
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const pct = ctx.proyecto.datos?.grossup_tm_pct;
  const res = useMemo(() => {
    if (!ctx.parametros?.length) return null;
    return {
      tm: resultadoTM(filas, ctx.tarifas, ctx.costos, ctx.reembolsables, pct),
      aequora: resultadoAequora(filas, ctx.tarifas, ctx.costos, ctx.reembolsables, pct),
      total: resultadoTotal(filas, ctx.costos, ctx.reembolsables),
    };
  }, [filas, ctx.parametros, ctx.tarifas, ctx.costos, ctx.reembolsables, pct]);

  if (!filas.length) return <div className="vacio">Todavía no hay días ni comprobantes cargados.</div>;
  if (!res) return <EstadoCobro filas={filas} />;

  const sinDefinir = pct == null || pct === '';
  const aDividir = `A definir en Distribución de ingresos (USD ${monto(res.tm.total.grossup)} a dividir)`;
  const TM = [
    ['ingresoTM', '1. Ingreso TM', 'Margen sobre la tarifa de Aequora por los días'],
    ['fee', '2. Ingreso reembolsables', 'Fee del 15 % sobre los reembolsables de VMOS'],
    ['compras', '3. Ingreso compras para Aequora', 'Recargo sobre lo que TM compra por cuenta de Aequora'],
    ['grossupTM', '4. Ingreso grossing up', sinDefinir ? aDividir : `${pct} % de lo que paga VMOS por los extranjeros`],
    ['gastos', '5. Gastos', 'Costos propios de TM'],
    ['resultado', '6. Resultado', 'Antes de IIBB, impuesto a débitos y créditos y estructura'],
  ];
  const AQ = [
    ['tarifa', '1. Ingreso Aequoramarine', 'Tarifa de Aequora por los días'],
    ['cm', '2. Company Man', 'Los paga TM por cuenta de Aequora'],
    ['grossupAequora', '3. Ingreso grossing up', sinDefinir ? aDividir : `${Math.round((100 - Number(pct)) * 100) / 100} % de lo que paga VMOS por los extranjeros`],
    ['gastos', '4. Gastos', 'Costos que le corresponden a Aequora, netos'],
    ['resultado', '5. Resultado', 'Lo que gana Aequoramarine'],
  ];

  const TOTAL = [
    ['facturado', '1. Facturado VMOS', 'Días, reembolsables y fee (por la HES si la hay)'],
    ['cm', '2. Company Man', 'Lo que cobran los Company Man'],
    ['reemb', '3. Reembolsables', 'Costo de los reembolsables'],
    ['gastos', '4. Gastos', 'Costos internos de TM y de Aequora'],
    ['resultado', '5. Resultado', `Terra Mare ${monto(res.tm.total.resultado)} · Aequoramarine ${monto(res.aequora.total.resultado)}${sinDefinir ? ` · grossing up a dividir ${monto(res.tm.total.grossup)}` : ''}`],
  ];

  return (
    <>
      <EstadoCobro filas={filas} />
      <div className="selector-vista">
        <button type="button" className={vista === 'tm' ? 'activa' : ''} onClick={() => setVista('tm')}>Terra Mare</button>
        <button type="button" className={vista === 'aequora' ? 'activa' : ''} onClick={() => setVista('aequora')}>Aequoramarine</button>
        <button type="button" className={vista === 'total' ? 'activa' : ''} onClick={() => setVista('total')}>Total</button>
      </div>
      {vista === 'tm' && <Slide titulo="Resultado Terra Mare" lineas={TM} res={res.tm} negativos={['gastos']} />}
      {vista === 'aequora' && <Slide titulo="Resultado Aequoramarine" lineas={AQ} res={res.aequora} negativos={['cm', 'gastos']} />}
      {vista === 'total' && <Slide titulo="Resultado del proyecto" lineas={TOTAL} res={res.total} negativos={['cm', 'reemb', 'gastos']} />}
      <p className="ayuda">USD sin IVA. "En curso" = lo cargado después del último certificado, hasta hoy. El detalle por persona y concepto está en Distribución de ingresos.</p>
    </>
  );
}
