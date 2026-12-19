import { useMemo } from 'react';
import { fecha, monto, nombreMes } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';
import { round2, sumar } from '../lib/calculo/fechas.js';
import { repartijas } from '../lib/calculo/repartija.js';

const nombreFila = (f) => (f.certificado ? `Cert. N.º ${f.certificado.numero}` : 'En curso');
const mayuscula = (t) => t.replace(/^./, (l) => l.toUpperCase());

// Cuadro de resultados: [clave, etiqueta, estilo]. Ingresos − costos = resultado, repartido en Aequora, grossing up y TM.
const RESULTADOS = [
  ['titulo', 'Ingresos', 'titulo'],
  ['tarifados', 'Días certificados (tarifados)'],
  ['reembolsablesConFee', 'Reembolsables + fee'],
  ['ajusteHes', 'Ajuste por la HES'],
  ['facturado', 'Total facturado', 'fuerte'],
  ['titulo', 'Costos', 'titulo'],
  ['reembolsables', 'Reembolsables (costo)'],
  ['pagoCM', 'Company Man (neto)'],
  ['costosInternos', 'Costos internos'],
  ['costos', 'Total costos', 'fuerte'],
  ['resultado', 'Resultado a repartir', 'total'],
  ['titulo', 'Reparto', 'titulo'],
  ['resultadoAequora', 'Parte Aequora'],
  ['retencion', 'Parte grossing up (retención exterior)', 'alerta'],
  ['margenTMConRetencion', 'Parte Terra Mare', 'fuerte'],
  ['pctTM', '% Terra Mare sobre lo facturado', 'pct'],
];

function valores(r) {
  const tarifados = Number(r.fila.totales.tarifados);
  const reembolsablesConFee = round2(Number(r.fila.totales.reembolsables) + Number(r.fila.totales.fee));
  const costosInternos = round2(r.costosTM + r.costosAequora);
  const costos = round2(r.reembolsables + r.pagoCM + costosInternos);
  return {
    ...r, tarifados, reembolsablesConFee, costosInternos, costos,
    ajusteHes: round2(r.facturado - tarifados - reembolsablesConFee),
    resultado: round2(r.facturado - costos),
    pctTM: r.facturado ? r.margenTMConRetencion / r.facturado : null,
  };
}

function CuadroResultados({ ctx, filas }) {
  const cols = useMemo(() => repartijas(filas, ctx.costos, ctx.reembolsables).map(valores).reverse(), [filas, ctx.costos, ctx.reembolsables]);
  const total = useMemo(() => {
    const t = {};
    for (const [k] of RESULTADOS) t[k] = sumar(cols, (c) => c[k]);
    t.pctTM = t.facturado ? t.margenTMConRetencion / t.facturado : null;
    return t;
  }, [cols]);
  const celda = (k, v) => (k === 'pctTM' ? (v == null ? '—' : `${(v * 100).toFixed(1).replace('.', ',')} %`) : monto(v));
  const visibles = RESULTADOS.filter(([k]) => k !== 'ajusteHes' || total.ajusteHes);

  return (
    <section>
      <h3>Cuadro de resultados</h3>
      <div className="tabla-scroll">
        <table className="tabla repartija">
          <thead>
            <tr>
              <th />
              {cols.map((c) => <th key={c.fila.clave} className="num">{nombreFila(c.fila)}<div className="ayuda">{mayuscula(nombreMes(c.fila.hasta))}</div></th>)}
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map(([k, n, estilo], i) => (estilo === 'titulo'
              ? <tr key={`t${i}`} className="titulo"><td colSpan={cols.length + 2}>{n}</td></tr>
              : (
                <tr key={k} className={estilo ?? ''}>
                  <td>{n}</td>
                  {cols.map((c) => <td key={c.fila.clave} className="num">{celda(k, c[k])}</td>)}
                  <td className="num">{celda(k, total[k])}</td>
                </tr>
              )))}
          </tbody>
        </table>
      </div>
      <p className="ayuda">
        USD sin IVA, por certificado ("En curso" = estimado con lo cargado hasta hoy). Aequora cobra por día de cada Company Man (neto del CM + su margen) y TM le paga el neto
        directo al Company Man; los reembolsables y el fee son de TM. Los costos internos se reparten según a quién le corresponden. El grossing up de los extranjeros va
        aparte hasta definir quién lo absorbe. Antes de IIBB, impuesto a débitos y créditos y estructura.
      </p>
    </section>
  );
}

export default function Resumen({ ctx }) {
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const tot = (f) => sumar(filas, f);

  if (!filas.length) return <div className="vacio">Todavía no hay días ni comprobantes cargados.</div>;
  const errores = [...new Set(filas.flatMap((f) => [...(f.errores ?? []), ...(f.economia?.errores ?? [])]))];

  return (
    <>
      <section>
        <h3>Certificaciones</h3>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>Certificado</th><th>Período</th><th>Estado</th>
                <th className="num">Tarifados</th><th className="num">Reembolsables</th><th className="num">Fee</th><th className="num">Total certificado</th>
              </tr>
            </thead>
            <tbody>
              {[...filas].reverse().map((f) => (
                <tr key={f.clave} className={f.certificado ? '' : 'apagada'}>
                  <td>{nombreFila(f)}<div className="ayuda">{mayuscula(nombreMes(f.hasta))}</div></td>
                  <td>{fecha(f.desde)} al {fecha(f.hasta)}</td>
                  <td>{f.certificado ? <span className={`chip estado-${f.certificado.estado}`}>{ESTADO_NOMBRE[f.certificado.estado]}</span> : <span className="chip alerta">A la fecha</span>}</td>
                  <td className="num">{monto(f.totales.tarifados)}</td>
                  <td className="num">{monto(f.totales.reembolsables)}</td>
                  <td className="num">{monto(f.totales.fee)}</td>
                  <td className="num fuerte">
                    {monto(f.totales.total)}
                    {f.certificado?.hes_total != null && Number(f.certificado.hes_total) !== Number(f.certificado.total) && (
                      <div className="ayuda">HES {monto(f.certificado.hes_total)}</div>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="total">
                <td colSpan={3}>Total</td>
                <td className="num">{monto(tot((f) => f.totales.tarifados))}</td>
                <td className="num">{monto(tot((f) => f.totales.reembolsables))}</td>
                <td className="num">{monto(tot((f) => f.totales.fee))}</td>
                <td className="num">{monto(tot((f) => f.totales.total))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="ayuda">USD sin IVA. "En curso" = días y comprobantes cargados después del último certificado, hasta hoy.</p>
        {errores.length > 0 && <ul className="alertas">{errores.map((e) => <li key={e} className="rojo">{e}</li>)}</ul>}
      </section>

      {ctx.parametros?.length > 0 && <CuadroResultados ctx={ctx} filas={filas} />}
    </>
  );
}
