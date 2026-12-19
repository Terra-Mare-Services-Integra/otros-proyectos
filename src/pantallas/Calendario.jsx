import { useMemo, useState } from 'react';
import { DIAS_SEMANA, fecha, nombreMes } from '../lib/formato.js';
import { filasCalendario, TIPO_NOMBRE } from '../lib/calculo/dias.js';
import { diaSemana, sumarDias, ultimoDiaDelMes } from '../lib/calculo/fechas.js';
import FormMovimiento from '../componentes/FormMovimiento.jsx';

const LEYENDA = [
  ['mob', 'V', 'Mob / Demob · viajando'],
  ['offshore', 'E', 'Offshore / embarcado'],
  ['overlap', 'R', 'Overlap / relevo'],
  ['standby', 'S', 'Standby / delay'],
  ['sin_certificar', '·', 'Sin certificar dentro de su período'],
];

// Columnas del resumen por concepto, a la derecha de cada mes.
const RESUMEN = [
  ['V', 'Mob / Demob', ['mob', 'demob']],
  ['E', 'Embarque', ['offshore']],
  ['R', 'Overlap', ['overlap']],
  ['S', 'Standby', ['standby']],
];
const porConcepto = (f) => RESUMEN.map(([, , tipos]) => f.celdas.filter((c) => c.movimiento && tipos.includes(c.tipo)).length);

const primeroDelMes = (iso) => `${iso.slice(0, 7)}-01`;
const mesSiguiente = (iso, n) => {
  const [y, m] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};

/** Un mes: la grilla de días por persona. */
export function Mes({ ctx, mes, personal, actual, editando, setEditando }) {
  const hasta = ultimoDiaDelMes(mes);
  const filas = useMemo(() => {
    const todas = filasCalendario({ movimientos: ctx.movimientos, personal, desde: mes, hasta, tope: ctx.hoy });
    // En meses pasados solo quien tuvo días; en el mes en curso, todo el personal activo (para poder cargar).
    return todas.filter((f) => f.dias > 0 || f.sinCertificar > 0 || f.celdas.some((c) => c.movimiento) || (actual && f.persona.activo !== false));
  }, [ctx.movimientos, personal, mes, hasta, ctx.hoy, actual]);
  const dias = useMemo(() => {
    const r = [];
    for (let d = mes; d <= hasta; d = sumarDias(d, 1)) r.push(d);
    return r;
  }, [mes, hasta]);
  const total = filas.reduce((a, f) => a + f.dias, 0);
  // Relleno hasta 31 columnas para que todos los meses tengan el mismo ancho y el resumen quede alineado.
  const relleno = Array.from({ length: 31 - dias.length }, (_, i) => i);

  function clic(persona, celda) {
    if (celda.movimiento) setEditando({ mes, mov: { ...celda.movimiento } });
    else if (ctx.editor) setEditando({ mes, mov: { persona_id: persona.id, desde: celda.fecha, hasta: celda.fecha, tipo: 'offshore' } });
  }

  return (
    <div className="mes-cal">
      <h2 className="titulo-mes">{nombreMes(mes)} <span className="ayuda">{total} días</span></h2>
      {!filas.length ? <div className="vacio">Sin movimientos este mes.</div> : (
        <div className="tabla-scroll">
          <table className="tabla calendario">
            <thead>
              <tr>
                <th className="fijo">Company Man</th>
                {dias.map((d) => (
                  <th key={d} className={`${d === ctx.hoy ? 'hoy' : ''} ${[0, 6].includes(diaSemana(d)) ? 'finde' : ''}`}>
                    <div>{DIAS_SEMANA[diaSemana(d)]}</div><div>{Number(d.slice(8))}</div>
                  </th>
                ))}
                {relleno.map((i) => <th key={`r${i}`} className="dia-relleno" />)}
                {RESUMEN.map(([l, n], i) => <th key={l} className={`num res-cal ${i === 0 ? 'res-ini' : ''}`} title={n}><div>{l}</div><div className="ayuda">{n}</div></th>)}
                <th className="num res-cal">Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.persona.id}>
                  <td className="fijo">{f.persona.nombre}<div className="ayuda">{f.persona.categoria === 'extranjero' ? 'Extranjero' : 'Local'}</div></td>
                  {f.celdas.map((c) => (
                    <td key={c.fecha}
                      className={`dia-celda ${c.tipo ? `t-${c.tipo}` : ''} ${c.fecha === ctx.hoy ? 'hoy' : ''} ${c.movimiento || ctx.editor ? 'clic' : ''}`}
                      title={c.movimiento ? `${TIPO_NOMBRE[c.movimiento.tipo]} · ${fecha(c.movimiento.desde)} al ${c.movimiento.hasta ? fecha(c.movimiento.hasta) : 'en curso'}` : c.tipo === 'sin_certificar' ? 'Sin certificar' : ''}
                      onClick={() => clic(f.persona, c)}>
                      {c.letra}
                    </td>
                  ))}
                  {relleno.map((i) => <td key={`r${i}`} className="dia-relleno" />)}
                  {porConcepto(f).map((n, i) => <td key={RESUMEN[i][0]} className={`num res-cal ${i === 0 ? 'res-ini' : ''} ${n ? '' : 'apagado'}`}>{n}</td>)}
                  <td className="num fuerte res-cal">{f.dias}{f.sinCertificar > 0 && <div className="ayuda rojo">{f.sinCertificar} sin cert.</div>}</td>
                </tr>
              ))}
            </tbody>
            {filas.length > 1 && (
              <tfoot>
                <tr className="subtotal">
                  <td className="fijo">Total del mes</td>
                  <td colSpan={31} />
                  {RESUMEN.map(([l], i) => <td key={l} className={`num res-cal ${i === 0 ? 'res-ini' : ''}`}>{filas.reduce((a, f) => a + porConcepto(f)[i], 0)}</td>)}
                  <td className="num fuerte res-cal">{total}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {editando?.mes === mes && <FormMovimiento key={editando.mov.id ?? `${editando.mov.persona_id}-${editando.mov.desde}`} ctx={ctx} inicial={editando.mov} alCerrar={() => setEditando(null)} />}
    </div>
  );
}

export default function Calendario({ ctx }) {
  const [editando, setEditando] = useState(null);
  const personal = useMemo(() => ctx.personal.filter((p) => p.activo !== false || ctx.movimientos.some((m) => m.persona_id === p.id)), [ctx.personal, ctx.movimientos]);
  // Todos los meses con movimientos hasta el mes en curso, el más reciente arriba.
  const meses = useMemo(() => {
    const actual = primeroDelMes(ctx.hoy);
    const inicios = ctx.movimientos.map((m) => primeroDelMes(m.desde));
    const primero = inicios.length ? inicios.reduce((a, b) => (b < a ? b : a)) : actual;
    const ultimo = inicios.reduce((a, b) => (b > a ? b : a), actual);
    const r = [];
    for (let m = ultimo; m >= primero; m = mesSiguiente(m, -1)) r.push(m);
    return r;
  }, [ctx.movimientos, ctx.hoy]);

  return (
    <section>
      <div className="encabezado">
        <ul className="leyenda-cal">
          {LEYENDA.map(([t, l, n]) => <li key={t}><span className={`dia t-${t}`}>{l}</span>{n}</li>)}
        </ul>
      </div>
      <p className="ayuda">Clic en un día para ver o editar su movimiento{ctx.editor ? ', o para crear uno en un día vacío' : ''}. Los movimientos en curso se pintan hasta hoy.</p>
      {!personal.length ? <div className="vacio">Cargá el personal del proyecto en Configuración.</div>
        : meses.map((m) => <Mes key={m} ctx={ctx} mes={m} personal={personal} actual={m === primeroDelMes(ctx.hoy)} editando={editando} setEditando={setEditando} />)}
    </section>
  );
}
