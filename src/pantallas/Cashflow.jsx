import { useMemo } from 'react';
import { supabase } from '../lib/supabase.js';
import { fecha, mensajeError, monto } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
import { facturacionPersonal } from '../lib/calculo/costos.js';
import { cuadrosResultados } from '../lib/calculo/resultados.js';
import { curvaDiaria, movimientosCaja, totalesCaja } from '../lib/calculo/caja.js';
import { round2 } from '../lib/calculo/fechas.js';

const fechaCorta = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Ingresos y egresos acumulados día a día. Línea llena hasta hoy, punteada lo estimado. */
function Curva({ puntos, hoy }) {
  if (puntos.length < 2) return null;
  const W = 900; const H = 240; const L = 70; const R = 12; const T = 12; const B = 28;
  const max = Math.max(...puntos.map((p) => Math.max(p.ent, p.sal)), 1);
  const x = (i) => L + (i / (puntos.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const iHoy = puntos.findIndex((p) => p.fecha > hoy);
  const corte = iHoy === -1 ? puntos.length - 1 : Math.max(iHoy - 1, 0);
  const linea = (k, desde, hasta) => puntos.slice(desde, hasta + 1).map((p, j) => `${j ? 'L' : 'M'}${x(desde + j).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
  const marcas = [0, 0.5, 1].map((f) => round2(max * f));
  const etiquetas = puntos.map((p, i) => ({ p, i })).filter(({ p, i }) => i === 0 || i === puntos.length - 1 || p.fecha.endsWith('-01'));
  const serie = (k, color) => (
    <>
      <path d={linea(k, 0, corte)} fill="none" stroke={color} strokeWidth="2.5" />
      {corte < puntos.length - 1 && <path d={linea(k, corte, puntos.length - 1)} fill="none" stroke={color} strokeWidth="2" strokeDasharray="5 4" />}
    </>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="curva-caja" role="img" aria-label="Ingresos y egresos acumulados">
      {marcas.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#e3e8ef" />
          <text x={L - 8} y={y(v) + 4} textAnchor="end" className="eje">{monto(v).replace(/,00$/, '')}</text>
        </g>
      ))}
      {etiquetas.map(({ p, i }) => <text key={p.fecha} x={x(i)} y={H - 8} textAnchor="middle" className="eje">{fechaCorta(p.fecha)}</text>)}
      {iHoy > 0 && <line x1={x(corte)} x2={x(corte)} y1={T} y2={H - B} stroke="#9aa5b4" strokeDasharray="2 3" />}
      {serie('ent', '#2e8b57')}
      {serie('sal', '#c0392b')}
    </svg>
  );
}

/** Cobros vs pagos de Terra Mare, quién pagó cada cosa y la curva día a día. Solo para quien edita. */
export default function Cashflow({ ctx }) {
  const datos = useMemo(() => ctx.proyecto.datos ?? {}, [ctx.proyecto.datos]);
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const mov = useMemo(() => {
    if (!ctx.parametros?.length) return [];
    const { filas: fp } = facturacionPersonal({ movimientos: ctx.movimientos, personal: ctx.personal, parametros: ctx.parametros, tope: ctx.hoy });
    const porPersona = new Map();
    for (const f of fp) {
      const p = porPersona.get(f.persona_id) ?? { persona_id: f.persona_id, nombre: f.nombre, neto: 0 };
      p.neto = round2(p.neto + f.aFacturar);
      porPersona.set(f.persona_id, p);
    }
    const res = cuadrosResultados(filas, ctx.tarifas, ctx.costos, ctx.reembolsables);
    const pct = datos.grossup_tm_pct;
    const grossupAequora = pct == null || pct === '' ? 0 : round2(res.tm.grossup * (1 - Number(pct) / 100));
    return movimientosCaja({
      filas, companyMen: [...porPersona.values()], pagos: datos.pagos_cm, cliente: ctx.proyecto.cliente || 'cliente',
      aequora: { aTransferir: res.aequora.aTransferir, fecha: datos.pago_aequora_fecha }, grossupAequora,
      reembolsables: ctx.reembolsables, costos: ctx.costos,
    });
  }, [ctx, filas, datos]);
  const t = useMemo(() => totalesCaja(mov), [mov]);
  const puntos = useMemo(() => curvaDiaria(mov, ctx.proyecto.inicio), [mov, ctx.proyecto.inicio]);

  async function fechaAequora(f) {
    if ((datos.pago_aequora_fecha ?? null) === f) return;
    try {
      const r = await supabase.from('op_proyectos').update({ datos: { ...datos, pago_aequora_fecha: f } }).eq('id', ctx.proyecto.id);
      if (r.error) throw r.error;
      await ctx.recargar('proyecto');
    } catch (e) {
      alert(`No se pudo guardar: ${mensajeError(e)}`);
    }
  }

  if (!ctx.parametros?.length) return <div className="vacio">Faltan los parámetros de pago (Configuración).</div>;
  if (!mov.length) return <div className="vacio">Todavía no hay cobros ni pagos.</div>;
  const saldoHoy = round2(t.cobrado - t.pagado);
  const KPIS = [
    ['Cobrado', t.cobrado, `de ${monto(t.cobrado + t.aCobrar)} · falta ${monto(t.aCobrar)}`],
    ['Pagado', t.pagado, `de ${monto(t.pagado + t.aPagar)} · falta ${monto(t.aPagar)}`],
    ['Caja hoy', saldoHoy, 'Cobrado − pagado'],
    ['Al cierre', round2(saldoHoy + t.aCobrar - t.aPagar), 'Cuando se cobre y pague todo'],
  ];

  return (
    <>
      <section>
        <h3>Caja de Terra Mare (USD sin IVA)</h3>
        <div className="kpis-tm">
          {KPIS.map(([n, v, ayuda], i) => (
            <div key={n} className={`kpi-tm ${i === 3 ? 'kpi-resultado' : ''}`}>
              <div className="kpi-tm-nombre">{n}</div>
              <div className={`kpi-tm-valor ${v < 0 && i !== 3 ? 'rojo' : ''}`}>{monto(v)}</div>
              <div className="ayuda">{ayuda}</div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3>Curva día a día</h3>
        <div className="leyenda-curva"><span className="l-ent" /> Cobros acumulados <span className="l-sal" /> Pagos acumulados <span className="ayuda">· punteado = estimado</span></div>
        <Curva puntos={puntos} hoy={ctx.hoy} />
      </section>

      <section>
        <h3>Movimientos</h3>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Concepto</th><th>Pagó / cobra</th><th className="num">Entra</th><th className="num">Sale</th><th className="num">Saldo TM</th></tr></thead>
            <tbody>
              {mov.map((m) => (
                <tr key={m.clave} className={m.real ? '' : 'apagada'}>
                  <td>
                    {m.editable
                      ? <input type="date" className="celda" defaultValue={m.fecha ?? ''} key={m.fecha ?? ''} onBlur={(e) => fechaAequora(e.target.value || null)} />
                      : (m.fecha ? fecha(m.fecha) : <span className="chip alerta">Pendiente</span>)}
                    {m.fecha && !m.real && !m.editable && <div className="ayuda">estimada</div>}
                  </td>
                  <td>{m.concepto}<div className="ayuda">{m.ref}</div></td>
                  <td>{m.quien}</td>
                  <td className="num">{m.importe > 0 ? monto(m.importe) : ''}</td>
                  <td className="num">{m.importe < 0 ? monto(-m.importe) : (m.informativo ? <span className="ayuda">{monto(m.informativo)} (no sale de TM)</span> : '')}</td>
                  <td className={`num fuerte ${m.saldo < 0 ? 'rojo' : ''}`}>{monto(m.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ayuda">
          En gris lo pendiente. El pago a cada Company Man (fecha y quién pagó) se carga en Facturación del personal; la fecha de cobro, en Certificaciones VMOS;
          la transferencia a Aequoramarine, acá. Si Aequoramarine le paga a un Company Man desde el exterior, no sale de TM y se le transfiere junto con su parte.
        </p>
      </section>
    </>
  );
}
