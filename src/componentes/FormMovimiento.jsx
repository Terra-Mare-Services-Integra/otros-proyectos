import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError } from '../lib/formato.js';
import { TIPOS, TIPO_NOMBRE, validarMovimiento } from '../lib/calculo/dias.js';
import { lineasTarifadas } from '../lib/calculo/certificacion.js';
import { certificadosPorMovimiento } from '../lib/proyecto.js';

const vacio = (base) => ({ persona_id: '', tipo: 'offshore', desde: '', hasta: '', certifica_como: '', tarifa_manual: '', observaciones: '', ...base });

/** Alta / edición / baja de un movimiento. `inicial` = fila existente o valores sugeridos (persona, desde). */
export default function FormMovimiento({ ctx, inicial, alCerrar }) {
  const existente = !!inicial?.id;
  const [m, setM] = useState(() => vacio(existente
    ? { ...inicial, hasta: inicial.hasta ?? '', certifica_como: inicial.certifica_como === 'offshore' ? 'offshore' : '', tarifa_manual: inicial.tarifa_manual ?? '', observaciones: inicial.observaciones ?? '' }
    : inicial));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const fila = useMemo(() => ({
    id: inicial?.id, proyecto_id: ctx.proyecto.id, persona_id: m.persona_id, tipo: m.tipo, desde: m.desde, hasta: m.hasta || null,
    certifica_como: m.tipo === 'overlap' && m.certifica_como ? m.certifica_como : null,
    tarifa_manual: m.tipo === 'standby' ? aNumero(m.tarifa_manual) : null,
    observaciones: m.observaciones.trim(),
  }), [m, inicial, ctx.proyecto.id]);

  const errores = useMemo(() => {
    const e = validarMovimiento(fila, ctx.movimientos);
    if (e.length || !fila.desde) return e;
    const { errores: sinTarifa } = lineasTarifadas({ movimientos: [fila], personal: ctx.personal, tarifas: ctx.tarifas, desde: fila.desde, hasta: fila.hasta ?? (ctx.hoy > fila.desde ? ctx.hoy : fila.desde) });
    return sinTarifa.map((x) => `${x}${fila.tipo === 'standby' ? ' Cargá la tarifa del standby.' : ''}`);
  }, [fila, ctx.movimientos, ctx.personal, ctx.tarifas, ctx.hoy]);

  const enCerts = existente ? (certificadosPorMovimiento(ctx.certificados, ctx.items).get(inicial.id) ?? []) : [];
  const presentados = enCerts.filter((c) => c.estado !== 'borrador');

  async function guardar(e) {
    e.preventDefault();
    if (errores.length) return;
    setGuardando(true);
    setError(null);
    try {
      const { id, ...datos } = fila;
      const r = existente
        ? await supabase.from('op_movimientos').update(datos).eq('id', id)
        : await supabase.from('op_movimientos').insert(datos);
      if (r.error) throw r.error;
      await ctx.recargar('movimientos');
      alCerrar();
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    if (!confirm('¿Borrar este movimiento? No se puede deshacer.')) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await supabase.from('op_movimientos').delete().eq('id', inicial.id);
      if (r.error) throw r.error;
      await ctx.recargar('movimientos');
      alCerrar();
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setGuardando(false);
    }
  }

  const set = (k) => (e) => setM({ ...m, [k]: e.target.value });
  const soloLectura = !ctx.editor;
  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>{existente ? 'Movimiento' : 'Nuevo movimiento'}</h3>
      <fieldset disabled={soloLectura || guardando}>
        <div className="fila">
          <label>Persona
            <select required value={m.persona_id} onChange={set('persona_id')}>
              <option value="">Elegir…</option>
              {ctx.personal.filter((p) => p.activo !== false || p.id === m.persona_id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          <label>Tipo de día
            <select value={m.tipo} onChange={set('tipo')}>{TIPOS.map((t) => <option key={t} value={t}>{TIPO_NOMBRE[t]}</option>)}</select>
          </label>
          <label>Desde<input type="date" required value={m.desde} onChange={set('desde')} /></label>
          <label>Hasta<input type="date" value={m.hasta} min={m.desde || undefined} onChange={set('hasta')} />
            <span className="ayuda">Vacío = en curso</span></label>
          {m.tipo === 'overlap' && (
            <label>Se certifica como
              <select value={m.certifica_como} onChange={set('certifica_como')}>
                <option value="">Overlap de su categoría</option>
                <option value="offshore">Offshore (saliente)</option>
              </select>
            </label>
          )}
          {m.tipo === 'standby' && (
            <label>Tarifa USD/día<input className="corto-monto" inputMode="decimal" value={m.tarifa_manual} onChange={set('tarifa_manual')} placeholder="según ocurrencia" /></label>
          )}
        </div>
        <label className="ancho">Observaciones<input value={m.observaciones} onChange={set('observaciones')} /></label>
      </fieldset>
      {m.tipo === 'overlap' && <p className="ayuda">Solo se certifica como Overlap al entrante; el saliente va como Offshore u Overlap de su categoría según lo acordado.</p>}
      {fila.desde && <p className="ayuda">{fila.hasta ? `${fecha(fila.desde)} al ${fecha(fila.hasta)}` : `Desde ${fecha(fila.desde)}, en curso`}</p>}
      {presentados.length > 0 && <p className="aviso alerta-texto">Este movimiento ya está en {presentados.map((c) => `el Cert. N.º ${c.numero}`).join(' y ')} (presentado): cambiarlo no modifica ese certificado.</p>}
      {errores.length > 0 && <ul className="alertas">{errores.map((x) => <li key={x} className="rojo">{x}</li>)}</ul>}
      {error && <p className="aviso error">{error}</p>}
      <div className="fila-botones">
        {!soloLectura && <button disabled={guardando || errores.length > 0}>{guardando ? 'Guardando…' : 'Guardar'}</button>}
        <button type="button" className="secundario" onClick={alCerrar}>{soloLectura ? 'Cerrar' : 'Cancelar'}</button>
        {!soloLectura && existente && <button type="button" className="secundario peligro" disabled={guardando} onClick={borrar}>Borrar</button>}
      </div>
    </form>
  );
}
