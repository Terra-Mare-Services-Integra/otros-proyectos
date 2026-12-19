import { useMemo, useState } from 'react';
import { fecha, monto } from '../lib/formato.js';
import { LETRA, TIPO_NOMBRE, diasSinCertificar, solapamientos } from '../lib/calculo/dias.js';
import { diasEntre } from '../lib/calculo/fechas.js';
import { certificadosPorMovimiento } from '../lib/proyecto.js';
import FormMovimiento from '../componentes/FormMovimiento.jsx';

export default function Movimientos({ ctx }) {
  const [editando, setEditando] = useState(null);
  const [persona, setPersona] = useState('');
  const enCert = useMemo(() => certificadosPorMovimiento(ctx.certificados, ctx.items), [ctx.certificados, ctx.items]);
  const nombre = useMemo(() => new Map(ctx.personal.map((p) => [p.id, p])), [ctx.personal]);
  const lista = useMemo(
    () => ctx.movimientos.filter((m) => !persona || m.persona_id === persona)
      .sort((a, b) => (nombre.get(a.persona_id)?.orden ?? 0) - (nombre.get(b.persona_id)?.orden ?? 0) || a.desde.localeCompare(b.desde)),
    [ctx.movimientos, persona, nombre],
  );
  const choques = solapamientos(ctx.movimientos);
  const sinCert = ctx.personal.map((p) => [p, diasSinCertificar(ctx.movimientos, p.id, ctx.hoy)]).filter(([, d]) => d.length);

  return (
    <section>
      <h3>Movimientos</h3>
      <div className="encabezado">
        <label>Persona
          <select value={persona} onChange={(e) => setPersona(e.target.value)}>
            <option value="">Todas</option>
            {ctx.personal.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>
        {ctx.editor && !editando && <button onClick={() => setEditando({ persona_id: persona, tipo: 'offshore' })}>+ Movimiento</button>}
      </div>
      {editando && <FormMovimiento key={editando.id ?? 'nuevo'} ctx={ctx} inicial={editando} alCerrar={() => setEditando(null)} />}

      {choques.length > 0 && <ul className="alertas">{choques.map(([a, b]) => <li key={`${a.id}-${b.id}`} className="rojo">{nombre.get(a.persona_id)?.nombre}: {TIPO_NOMBRE[a.tipo]} y {TIPO_NOMBRE[b.tipo]} se superponen.</li>)}</ul>}
      {sinCert.length > 0 && (
        <ul className="alertas">
          {sinCert.map(([p, d]) => <li key={p.id}>{p.nombre}: {d.length} día{d.length === 1 ? '' : 's'} sin certificar dentro de su período ({d.map(fecha).join(', ')}).</li>)}
        </ul>
      )}

      {!lista.length ? <div className="vacio">No hay movimientos cargados.</div> : (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr><th>Persona</th><th>Tipo</th><th>Desde</th><th>Hasta</th><th className="num">Días</th><th>Certifica como</th><th>Certificado</th><th>Observaciones</th><th /></tr>
            </thead>
            <tbody>
              {lista.map((m) => {
                const certs = enCert.get(m.id) ?? [];
                return (
                  <tr key={m.id} className="fila-link" onClick={() => setEditando({ ...m })}>
                    <td>{nombre.get(m.persona_id)?.nombre ?? '—'}</td>
                    <td><span className={`dia t-${m.tipo}`}>{LETRA[m.tipo]}</span> {TIPO_NOMBRE[m.tipo]}</td>
                    <td>{fecha(m.desde)}</td>
                    <td>{m.hasta ? fecha(m.hasta) : <span className="chip alerta">En curso</span>}</td>
                    <td className="num">{m.hasta ? diasEntre(m.desde, m.hasta) : `${diasEntre(m.desde, ctx.hoy > m.desde ? ctx.hoy : m.desde)} a hoy`}</td>
                    <td>{m.tipo === 'overlap' ? (m.certifica_como === 'offshore' ? 'Offshore' : 'Overlap') : m.tipo === 'standby' ? (m.tarifa_manual != null ? `USD ${monto(m.tarifa_manual)}/día` : 'Tarifa del proyecto') : ''}</td>
                    <td>{certs.map((c) => <span key={c.id} className="chip">N.º {c.numero}</span>)}</td>
                    <td className="una-linea">{m.observaciones}</td>
                    <td className="acciones"><button className="terciario chico" onClick={(e) => { e.stopPropagation(); setEditando({ ...m }); }}>{ctx.editor ? 'Editar' : 'Ver'}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="ayuda">Días = hasta − desde + 1. Una persona no puede tener dos movimientos el mismo día. Mob y Demob se cargan por separado aunque compartan tarifa.</p>
    </section>
  );
}
