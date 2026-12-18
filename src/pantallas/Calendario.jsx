import { useMemo, useState } from 'react';
import { DIAS_SEMANA, fecha, nombreMes } from '../lib/formato.js';
import { filasCalendario, TIPO_NOMBRE } from '../lib/calculo/dias.js';
import { diaSemana, ultimoDiaDelMes } from '../lib/calculo/fechas.js';
import FormMovimiento from '../componentes/FormMovimiento.jsx';

const LEYENDA = [
  ['mob', 'V', 'Mob / viajando'],
  ['offshore', 'E', 'Offshore / embarcado'],
  ['overlap', 'R', 'Overlap / relevo'],
  ['demob', 'B', 'Demob / baja del barco'],
  ['standby', 'S', 'Standby / delay'],
  ['sin_certificar', '·', 'Sin certificar dentro de su período'],
];

const primeroDelMes = (iso) => `${iso.slice(0, 7)}-01`;
const mesSiguiente = (iso, n) => {
  const [y, m] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};

export default function Calendario({ ctx }) {
  const [mes, setMes] = useState(() => primeroDelMes(ctx.hoy));
  const [editando, setEditando] = useState(null);
  const hasta = ultimoDiaDelMes(mes);
  const personal = useMemo(() => ctx.personal.filter((p) => p.activo !== false || ctx.movimientos.some((m) => m.persona_id === p.id)), [ctx.personal, ctx.movimientos]);
  const filas = useMemo(
    () => filasCalendario({ movimientos: ctx.movimientos, personal, desde: mes, hasta, tope: ctx.hoy }),
    [ctx.movimientos, personal, mes, hasta, ctx.hoy],
  );
  const dias = filas[0]?.celdas.map((c) => c.fecha) ?? [];

  function clic(persona, celda) {
    if (celda.movimiento) setEditando({ ...celda.movimiento });
    else if (ctx.editor) setEditando({ persona_id: persona.id, desde: celda.fecha, hasta: celda.fecha, tipo: 'offshore' });
  }

  return (
    <section>
      <div className="encabezado">
        <div className="fila">
          <button className="secundario chico" onClick={() => setMes(mesSiguiente(mes, -1))} aria-label="Mes anterior">←</button>
          <h2 className="titulo-mes">{nombreMes(mes)}</h2>
          <button className="secundario chico" onClick={() => setMes(mesSiguiente(mes, 1))} aria-label="Mes siguiente">→</button>
          {mes !== primeroDelMes(ctx.hoy) && <button className="terciario chico" onClick={() => setMes(primeroDelMes(ctx.hoy))}>Hoy</button>}
        </div>
        <ul className="leyenda-cal">
          {LEYENDA.map(([t, l, n]) => <li key={t}><span className={`dia t-${t}`}>{l}</span>{n}</li>)}
        </ul>
      </div>

      {!personal.length ? <div className="vacio">Cargá el personal del proyecto en Configuración.</div> : (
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
                <th className="num">Días</th>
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
                  <td className="num fuerte">{f.dias}{f.sinCertificar > 0 && <div className="ayuda rojo">{f.sinCertificar} sin cert.</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="ayuda">Clic en un día para ver o editar su movimiento{ctx.editor ? ', o para crear uno en un día vacío' : ''}. Los movimientos en curso se pintan hasta hoy.</p>
      {editando && <FormMovimiento key={editando.id ?? `${editando.persona_id}-${editando.desde}`} ctx={ctx} inicial={editando} alCerrar={() => setEditando(null)} />}
    </section>
  );
}
