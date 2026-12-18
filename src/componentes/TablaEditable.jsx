import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, mensajeError } from '../lib/formato.js';

/**
 * Tabla con edición por fila. columnas = [{ k, nombre, tipo: 'texto'|'numero'|'fecha'|'select'|'bool', opciones, ancho, requerido }].
 * Cada fila guarda sola (botón "Guardar" cuando cambió). `nueva` = valores de una fila nueva (null = sin alta).
 */
export default function TablaEditable({ tabla, filas, columnas, nueva, alGuardar, borrable = false, textoNueva = '+ Agregar' }) {
  const [agregando, setAgregando] = useState(false);
  return (
    <div className="tabla-scroll">
      <table className="tabla editable">
        <thead><tr>{columnas.map((c) => <th key={c.k} className={c.tipo === 'numero' ? 'num' : ''}>{c.nombre}</th>)}<th /></tr></thead>
        <tbody>
          {filas.map((f) => <Fila key={f.id} tabla={tabla} fila={f} columnas={columnas} alGuardar={alGuardar} borrable={borrable} />)}
          {agregando && nueva && <Fila tabla={tabla} fila={nueva} columnas={columnas} alGuardar={async () => { setAgregando(false); await alGuardar(); }} alCancelar={() => setAgregando(false)} />}
        </tbody>
      </table>
      {nueva && !agregando && <div className="fila-botones"><button className="secundario chico" onClick={() => setAgregando(true)}>{textoNueva}</button></div>}
    </div>
  );
}

const aTexto = (v, tipo) => (v == null ? '' : tipo === 'bool' ? !!v : String(v));

function Fila({ tabla, fila, columnas, alGuardar, alCancelar, borrable }) {
  const nueva = !fila.id;
  const [valores, setValores] = useState(() => Object.fromEntries(columnas.map((c) => [c.k, aTexto(fila[c.k], c.tipo)])));
  const [guardando, setGuardando] = useState(false);
  const cambio = nueva || columnas.some((c) => valores[c.k] !== aTexto(fila[c.k], c.tipo));
  const falta = columnas.some((c) => c.requerido && (valores[c.k] === '' || valores[c.k] == null));

  async function guardar() {
    setGuardando(true);
    try {
      const datos = Object.fromEntries(columnas.filter((c) => !c.soloLectura).map((c) => {
        const v = valores[c.k];
        if (c.tipo === 'numero') return [c.k, aNumero(v)];
        if (c.tipo === 'bool') return [c.k, !!v];
        return [c.k, v === '' ? (c.tipo === 'texto' ? '' : null) : v];
      }));
      const { id: _id, ...base } = fila; // eslint-disable-line no-unused-vars
      const r = nueva
        ? await supabase.from(tabla).insert({ ...Object.fromEntries(Object.entries(base).filter(([k]) => !columnas.some((c) => c.k === k))), ...datos })
        : await supabase.from(tabla).update(datos).eq('id', fila.id);
      if (r.error) throw r.error;
      await alGuardar();
    } catch (e) {
      alert(`No se pudo guardar: ${mensajeError(e)}`);
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    if (!confirm('¿Borrar esta fila? No se puede deshacer.')) return;
    setGuardando(true);
    try {
      const r = await supabase.from(tabla).delete().eq('id', fila.id);
      if (r.error) throw r.error;
      await alGuardar();
    } catch (e) {
      alert(`No se pudo borrar: ${mensajeError(e)}`);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <tr className={cambio && !nueva ? 'cambiada' : ''}>
      {columnas.map((c) => {
        const v = valores[c.k];
        const set = (x) => setValores((s) => ({ ...s, [c.k]: x }));
        let campo;
        if (c.soloLectura) campo = <span>{c.mostrar ? c.mostrar(fila[c.k]) : String(fila[c.k] ?? '')}</span>;
        else if (c.tipo === 'select') campo = <select value={v} onChange={(e) => set(e.target.value)}>{c.opciones.map(([val, n]) => <option key={val} value={val}>{n}</option>)}</select>;
        else if (c.tipo === 'bool') campo = <input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} />;
        else if (c.tipo === 'fecha') campo = <input type="date" value={v} onChange={(e) => set(e.target.value)} />;
        else campo = <input className={`celda ${c.tipo === 'numero' ? 'num' : ''}`} style={c.ancho ? { width: c.ancho } : undefined} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} value={v} placeholder={c.placeholder} onChange={(e) => set(e.target.value)} />;
        return <td key={c.k} className={c.tipo === 'numero' ? 'num' : c.tipo === 'bool' ? 'centro' : ''}>{campo}</td>;
      })}
      <td className="acciones">
        {cambio && <button className="chico" disabled={guardando || falta} onClick={guardar}>{guardando ? '…' : 'Guardar'}</button>}
        {nueva && <button className="terciario chico" onClick={alCancelar}>Cancelar</button>}
        {!nueva && borrable && !cambio && <button className="terciario chico peligro" disabled={guardando} onClick={borrar}>Borrar</button>}
      </td>
    </tr>
  );
}
