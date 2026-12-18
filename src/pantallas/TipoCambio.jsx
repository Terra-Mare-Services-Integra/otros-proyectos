import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { fecha, mensajeError, tc as fTc } from '../lib/formato.js';
import { parsearCsvBna } from '../lib/calculo/tc.js';

export default function TipoCambio({ ctx }) {
  const [csv, setCsv] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [importando, setImportando] = useState(false);
  const [error, setError] = useState(null);
  const [mes, setMes] = useState('');

  // Qué comprobantes usan cada cotización.
  const usos = useMemo(() => {
    const m = new Map();
    for (const r of ctx.reembolsables) if (r.tc_fecha) m.set(r.tc_fecha, (m.get(r.tc_fecha) ?? 0) + 1);
    return m;
  }, [ctx.reembolsables]);
  const meses = [...new Set(ctx.serie.map((s) => s.fecha.slice(0, 7)))].reverse();
  const lista = ctx.serie.filter((s) => !mes || s.fecha.startsWith(mes)).slice().reverse();

  async function leer(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    setResultado(null);
    setError(null);
    if (!f) return;
    try {
      const filas = parsearCsvBna(await f.text());
      if (!filas.length) throw new Error('No se encontraron cotizaciones. El CSV del BNA tiene que tener "Moneda;Fecha cotizacion;Compra;Venta;".');
      setCsv({ nombre: f.name, filas });
    } catch (err) {
      setError(mensajeError(err));
    }
  }

  async function importar() {
    setImportando(true);
    setError(null);
    try {
      const { data, error: err } = await supabase.rpc('op_importar_tc', { filas: csv.filas.map(({ fecha: f, venta }) => ({ fecha: f, venta })) });
      if (err) throw err;
      setResultado(data);
      setCsv(null);
      await ctx.recargar('serie');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setImportando(false);
    }
  }

  return (
    <section>
      <p className="aviso">
        BNA dólar divisa vendedor. La serie se actualiza sola todos los días desde el BCRA (la misma que usa Loading Masters).
        Para completar fechas que falten, importá el CSV que se descarga del histórico del BNA: solo se agregan las fechas que no están y se avisa si alguna difiere.
      </p>
      {ctx.editor && (
        <div className="fila-botones">
          <label className="subir"><span className="boton-chico">Elegir CSV del BNA</span><input type="file" accept=".csv,text/csv,text/plain" hidden onChange={leer} /></label>
          {csv && <>
            <span className="aviso">{csv.nombre}: {csv.filas.length} cotizaciones del {fecha(csv.filas[0].fecha)} al {fecha(csv.filas.at(-1).fecha)}.</span>
            <button className="chico" disabled={importando} onClick={importar}>{importando ? 'Importando…' : 'Importar'}</button>
            <button className="terciario chico" onClick={() => setCsv(null)}>Cancelar</button>
          </>}
        </div>
      )}
      {error && <p className="aviso error">{error}</p>}
      {resultado && (
        <div className="aviso ok">
          Importado: {resultado.agregadas} fecha{resultado.agregadas === 1 ? '' : 's'} nueva{resultado.agregadas === 1 ? '' : 's'}, {resultado.iguales} igual{resultado.iguales === 1 ? '' : 'es'} a lo guardado.
          {resultado.distintas?.length > 0 && (
            <ul className="alertas">
              {resultado.distintas.map((d) => <li key={d.fecha} className="rojo">{fecha(d.fecha)}: CSV {fTc(d.csv)} · guardado {fTc(d.guardado)} (no se cambió)</li>)}
            </ul>
          )}
        </div>
      )}

      <div className="encabezado bloque">
        <h3>Histórico</h3>
        <label>Mes
          <select value={mes} onChange={(e) => setMes(e.target.value)}>
            <option value="">Todos</option>
            {meses.map((m) => <option key={m} value={m}>{m.slice(5)}/{m.slice(0, 4)}</option>)}
          </select>
        </label>
      </div>
      {!lista.length ? <div className="vacio">No hay cotizaciones.</div> : (
        <div className="tabla-scroll alto">
          <table className="tabla">
            <thead><tr><th>Fecha</th><th className="num">Venta</th><th>Usado en</th></tr></thead>
            <tbody>
              {lista.map((s) => (
                <tr key={s.fecha}>
                  <td>{fecha(s.fecha)}</td>
                  <td className="num">{fTc(s.valor)}</td>
                  <td>{usos.get(s.fecha) ? `${usos.get(s.fecha)} comprobante${usos.get(s.fecha) === 1 ? '' : 's'}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
