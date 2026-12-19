import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError, monto, tc as fTc } from '../lib/formato.js';
import { convertir } from '../lib/calculo/reembolsables.js';
import { EMPRESAS, aTrasladar, claveDeCosto } from '../lib/calculo/repartija.js';
import { filasResumen } from '../lib/proyecto.js';
import { sumar } from '../lib/calculo/fechas.js';
import { abrir, borrarArchivo, rutaArchivo, sello, subir } from '../lib/archivos.js';

const vacio = () => ({ fecha: '', concepto: '', proveedor: '', comprobante: '', moneda: 'ARS', importe: '', tc_manual: false, tc: '', pagado_por: 'tm', a_cargo_de: 'tm', recargo: '0', certificado_id: '', notas: '' });
const numTexto = (v) => (v == null ? '' : String(v).replace('.', ','));

export function FormCosto({ ctx, inicial, alCerrar }) {
  const existente = !!inicial?.id;
  const [c, setC] = useState(() => (existente
    ? { ...vacio(), ...inicial, importe: numTexto(inicial.importe), tc: inicial.tc_manual ? numTexto(inicial.tc) : '', recargo: numTexto(Math.round(Number(inicial.recargo_pct ?? 0) * 10000) / 100), certificado_id: inicial.certificado_id ?? '' }
    : vacio()));
  const [archivo, setArchivo] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setC({ ...c, [k]: e.target.value });

  const importe = aNumero(c.importe);
  const conv = useMemo(
    () => (c.moneda === 'USD' ? { tc: null, tc_fecha: null, importe_usd: importe } : convertir({ fecha: c.fecha, neto_ars: importe, tc_manual: c.tc_manual, tc: aNumero(c.tc) }, ctx.serie)),
    [c.moneda, c.fecha, importe, c.tc_manual, c.tc, ctx.serie],
  );
  const recargo = (aNumero(c.recargo) ?? 0) / 100;
  const cruzado = c.pagado_por !== c.a_cargo_de;
  const bloqueado = !/^20\d\d-\d\d-\d\d$/.test(c.fecha) || !c.concepto.trim() || !(importe > 0) || !(conv.importe_usd > 0) || recargo < 0 || recargo >= 1;

  async function guardar(e) {
    e.preventDefault();
    if (bloqueado) return;
    setGuardando(true);
    setError(null);
    try {
      const fila = {
        proyecto_id: ctx.proyecto.id, fecha: c.fecha, concepto: c.concepto.trim(), proveedor: c.proveedor.trim(), comprobante: c.comprobante.trim(),
        moneda: c.moneda, importe, tc: c.moneda === 'ARS' ? conv.tc : null, tc_fecha: c.moneda === 'ARS' ? conv.tc_fecha : null,
        tc_manual: c.moneda === 'ARS' && !!c.tc_manual, importe_usd: conv.importe_usd,
        pagado_por: c.pagado_por, a_cargo_de: c.a_cargo_de, recargo_pct: cruzado ? recargo : 0,
        certificado_id: c.certificado_id || null, notas: c.notas.trim(),
      };
      let id = inicial?.id;
      if (existente) {
        const u = await supabase.from('op_costos').update(fila).eq('id', id);
        if (u.error) throw u.error;
      } else {
        const ins = await supabase.from('op_costos').insert(fila).select('id').maybeSingle();
        if (ins.error) throw ins.error;
        id = ins.data?.id;
      }
      if (archivo && id) {
        const ruta = rutaArchivo(ctx.proyecto.id, 'costos', `${id.slice(0, 8)}-${sello()}`, archivo.name);
        await subir(ruta, archivo);
        const u2 = await supabase.from('op_costos').update({ archivo_ruta: ruta }).eq('id', id);
        if (u2.error) throw u2.error;
        if (inicial?.archivo_ruta && inicial.archivo_ruta !== ruta) await borrarArchivo(inicial.archivo_ruta).catch(() => {});
      }
      await ctx.recargar('costos');
      alCerrar();
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>{existente ? 'Costo interno' : 'Nuevo costo interno (no se le cobra al cliente)'}</h3>
      <fieldset disabled={guardando}>
        <div className="fila">
          <label>Fecha<input type="date" required min="2000-01-01" max="2099-12-31" value={c.fecha} onChange={set('fecha')} /></label>
          <label>Concepto<input required value={c.concepto} onChange={set('concepto')} placeholder="Ej.: Seguro de vida" list="op-costos-conceptos" /></label>
          <label>Proveedor<input value={c.proveedor} onChange={set('proveedor')} /></label>
          <label>Comprobante<input value={c.comprobante} onChange={set('comprobante')} placeholder="FC A 00001-00000123" /></label>
        </div>
        <datalist id="op-costos-conceptos">{[...new Set((ctx.costos ?? []).map((x) => x.concepto))].map((x) => <option key={x} value={x} />)}</datalist>
        <div className="fila">
          <label>Moneda<select value={c.moneda} onChange={set('moneda')}><option>ARS</option><option>USD</option></select></label>
          <label>Importe neto sin IVA ({c.moneda})<input className="corto-monto num" required inputMode="decimal" value={c.importe} onChange={set('importe')} /></label>
          {c.moneda === 'ARS' && <>
            <label className="casilla"><input type="checkbox" checked={c.tc_manual} onChange={(e) => setC({ ...c, tc_manual: e.target.checked })} />TC manual</label>
            {c.tc_manual && <label>TC<input className="corto-monto num" inputMode="decimal" value={c.tc} onChange={set('tc')} /></label>}
          </>}
          <label>PDF<input type="file" accept="application/pdf,image/*" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></label>
        </div>
        <div className="fila">
          <label>Lo pagó<select value={c.pagado_por} onChange={set('pagado_por')}>{Object.entries(EMPRESAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label>Le corresponde a<select value={c.a_cargo_de} onChange={set('a_cargo_de')}>{Object.entries(EMPRESAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          {cruzado && <label>Recargo al trasladarlo (%)<input className="corto-monto num" inputMode="decimal" value={c.recargo} onChange={set('recargo')} /></label>}
          <label>Imputar a
            <select value={c.certificado_id} onChange={set('certificado_id')}>
              <option value="">Según la fecha</option>
              {[...ctx.certificados].sort((a, b) => b.numero - a.numero).map((x) => <option key={x.id} value={x.id}>Cert. N.º {x.numero} ({fecha(x.desde)} al {fecha(x.hasta)})</option>)}
            </select>
          </label>
        </div>
        <label className="ancho">Notas<input value={c.notas} onChange={set('notas')} /></label>
      </fieldset>
      <p className="aviso">
        {c.moneda === 'ARS'
          ? conv.tc ? <>TC BNA divisa vendedor <strong>{fTc(conv.tc)}</strong>{conv.tc_fecha !== c.fecha && !c.tc_manual && <> (del {fecha(conv.tc_fecha)})</>} → <strong>USD {monto(conv.importe_usd)}</strong></>
            : c.fecha ? <span className="rojo">No hay cotización para esa fecha: importala en Tipo de cambio o cargá el TC a mano.</span> : 'Elegí la fecha para calcular el TC.'
          : importe > 0 ? <>USD {monto(importe)}</> : null}
        {cruzado && conv.importe_usd > 0 && <> · Se le {c.pagado_por === 'tm' ? 'descuenta a Aequora' : 'suma a Aequora'} <strong>USD {monto(Math.round(conv.importe_usd * (1 + recargo) * 100) / 100)}</strong>.</>}
      </p>
      {error && <p className="aviso error">{error}</p>}
      <div className="fila-botones">
        <button disabled={guardando || bloqueado}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="secundario" onClick={alCerrar}>Cancelar</button>
      </div>
    </form>
  );
}

/** Costos del proyecto que no se cobran al cliente, y a qué empresa le corresponde cada uno. */
export default function Costos({ ctx }) {
  const [editando, setEditando] = useState(null);
  const costos = useMemo(() => [...(ctx.costos ?? [])].sort((a, b) => b.fecha.localeCompare(a.fecha)), [ctx.costos]);
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const nombreFila = (clave) => { const f = filas.find((x) => x.clave === clave); return f ? (f.certificado ? `Cert. N.º ${f.certificado.numero}` : 'En curso') : '—'; };
  const total = (f) => sumar(costos.filter(f), (c) => c.importe_usd);

  async function borrar(c) {
    if (!confirm(`¿Borrar el costo "${c.concepto}" del ${fecha(c.fecha)}? No se puede deshacer.`)) return;
    try {
      const d = await supabase.from('op_costos').delete().eq('id', c.id);
      if (d.error) throw d.error;
      if (c.archivo_ruta) await borrarArchivo(c.archivo_ruta).catch(() => {});
      await ctx.recargar('costos');
    } catch (e) {
      alert(`No se pudo borrar: ${mensajeError(e)}`);
    }
  }

  return (
    <section>
      <div className="kpis">
        <div className="kpi"><span className="etiqueta">Pagados por Terra Mare</span><span className="kpi-valor mono">USD {monto(total((c) => c.pagado_por === 'tm'))}</span></div>
        <div className="kpi"><span className="etiqueta">Pagados por Aequora</span><span className="kpi-valor mono">USD {monto(total((c) => c.pagado_por === 'aequora'))}</span></div>
        <div className="kpi"><span className="etiqueta">TM pagó por cuenta de Aequora</span><span className="kpi-valor mono">USD {monto(sumar(costos.filter((c) => c.pagado_por === 'tm' && c.a_cargo_de === 'aequora'), aTrasladar))}</span><span className="ayuda">se le descuenta a Aequora (con recargo)</span></div>
        {ctx.editor && !editando && <div className="kpi-accion"><button onClick={() => setEditando({})}>+ Costo</button></div>}
      </div>
      {editando && <FormCosto key={editando.id ?? 'nuevo'} ctx={ctx} inicial={editando} alCerrar={() => setEditando(null)} />}

      {!costos.length ? <div className="vacio">Todavía no hay costos cargados. Acá van los gastos del proyecto que no se le cobran al cliente: seguros, EPP, exámenes, etc.</div> : (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>Fecha</th><th>Concepto</th><th>Proveedor</th><th className="num">Importe</th><th className="num">TC</th><th className="num">USD</th>
                <th>Lo pagó</th><th>Le corresponde a</th><th className="num">Se traslada</th><th>Imputado a</th><th>PDF</th><th />
              </tr>
            </thead>
            <tbody>
              {costos.map((c) => (
                <tr key={c.id}>
                  <td>{fecha(c.fecha)}</td>
                  <td>{c.concepto}{c.notas && <div className="ayuda">{c.notas}</div>}</td>
                  <td>{c.proveedor}{c.comprobante && <div className="ayuda mono">{c.comprobante}</div>}</td>
                  <td className="num">{c.moneda} {monto(c.importe)}</td>
                  <td className="num">{c.moneda === 'ARS' ? fTc(c.tc) : ''}</td>
                  <td className="num fuerte">{monto(c.importe_usd)}</td>
                  <td>{EMPRESAS[c.pagado_por]}</td>
                  <td>{EMPRESAS[c.a_cargo_de]}</td>
                  <td className="num">{c.pagado_por !== c.a_cargo_de ? <>{monto(aTrasladar(c))}{Number(c.recargo_pct) > 0 && <div className="ayuda">+{Math.round(Number(c.recargo_pct) * 10000) / 100} %</div>}</> : '—'}</td>
                  <td>{nombreFila(claveDeCosto(c, filas))}{!c.certificado_id && <div className="ayuda">por fecha</div>}</td>
                  <td>{c.archivo_ruta ? <button className="enlace" onClick={() => abrir(c.archivo_ruta)}>📎 Ver</button> : ''}</td>
                  <td className="acciones">
                    {ctx.editor && <>
                      <button className="terciario chico" onClick={() => setEditando({ ...c })}>Editar</button>
                      <button className="terciario chico peligro" onClick={() => borrar(c)}>Borrar</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="ayuda">Neto de IVA, en USD (los de pesos al BNA divisa vendedor de su fecha). Si lo pagó una empresa y le correspondía a la otra, se traslada en la repartija con el recargo que elijas.</p>
    </section>
  );
}
