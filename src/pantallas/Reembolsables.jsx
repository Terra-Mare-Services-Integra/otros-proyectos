import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError, monto, pct, tc as fTc } from '../lib/formato.js';
import { ITEMS, buscarDuplicado, convertir, totalesReembolsables } from '../lib/calculo/reembolsables.js';
import { abrir, borrarArchivo, rutaArchivo, subir } from '../lib/archivos.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';

const TIPOS_COMPROBANTE = ['FC A', 'FC B', 'FC C', 'FC E', 'NC A', 'NC B', 'Ticket', 'Otro'];
const vacio = () => ({ pagado_por: 'tm', fecha: '', proveedor: '', proveedor_cuit: '', tipo_comprobante: 'FC A', numero: '', item: 'R1', personas: [], concepto: '', neto_ars: '', iva_ars: '', total_ars: '', tc_manual: false, tc: '' });

export function FormReembolsable({ ctx, inicial, alCerrar }) {
  const existente = !!inicial?.id;
  const [r, setR] = useState(() => (existente
    ? { ...vacio(), ...inicial, neto_ars: String(inicial.neto_ars ?? ''), iva_ars: inicial.iva_ars != null ? String(inicial.iva_ars) : '', total_ars: inicial.total_ars != null ? String(inicial.total_ars) : '', tc: inicial.tc_manual ? String(inicial.tc ?? '') : '' }
    : vacio()));
  const [archivo, setArchivo] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const neto = aNumero(r.neto_ars);
  const conv = useMemo(() => convertir({ fecha: r.fecha, neto_ars: neto, tc_manual: r.tc_manual, tc: aNumero(r.tc) }, ctx.serie), [r.fecha, neto, r.tc_manual, r.tc, ctx.serie]);
  const dup = useMemo(() => buscarDuplicado(ctx.reembolsables, { ...r, id: inicial?.id }), [ctx.reembolsables, r, inicial]);
  const bloqueado = !!dup.exacto || !(neto > 0) || !/^20\d\d-\d\d-\d\d$/.test(r.fecha ?? "") || !r.proveedor.trim() || !r.numero.trim() || conv.importe_usd == null;

  const set = (k) => (e) => setR({ ...r, [k]: e.target.value });
  const togglePersona = (id) => setR({ ...r, personas: r.personas.includes(id) ? r.personas.filter((x) => x !== id) : [...r.personas, id] });

  async function guardar(e) {
    e.preventDefault();
    if (bloqueado) return;
    setGuardando(true);
    setError(null);
    try {
      const fila = {
        proyecto_id: ctx.proyecto.id, fecha: r.fecha, proveedor: r.proveedor.trim(), proveedor_cuit: r.proveedor_cuit.trim(),
        tipo_comprobante: r.tipo_comprobante, numero: r.numero.trim(), item: r.item, personas: r.personas, concepto: r.concepto.trim(),
        neto_ars: neto, iva_ars: aNumero(r.iva_ars), total_ars: aNumero(r.total_ars),
        tc: conv.tc, tc_fecha: conv.tc_fecha, tc_manual: !!r.tc_manual, importe_usd: conv.importe_usd, clave: '', pagado_por: r.pagado_por,
      };
      let id = inicial?.id;
      if (existente) {
        const u = await supabase.from('op_reembolsables').update(fila).eq('id', id);
        if (u.error) throw u.error;
      } else {
        const ins = await supabase.from('op_reembolsables').insert(fila).select('id').maybeSingle();
        if (ins.error) throw ins.error;
        id = ins.data?.id;
      }
      if (archivo && id) {
        const ruta = rutaArchivo(ctx.proyecto.id, 'reembolsables', id.slice(0, 8), archivo.name);
        await subir(ruta, archivo);
        const u2 = await supabase.from('op_reembolsables').update({ archivo_ruta: ruta }).eq('id', id);
        if (u2.error) throw u2.error;
        if (inicial?.archivo_ruta && inicial.archivo_ruta !== ruta) await borrarArchivo(inicial.archivo_ruta).catch(() => {});
      }
      await ctx.recargar('reembolsables');
      alCerrar();
    } catch (err) {
      const m = mensajeError(err);
      setError(m.includes('op_reembolsables_sin_duplicar') ? 'Ese comprobante ya está cargado (mismo proveedor, tipo y número).' : m);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>{existente ? 'Reembolsable' : 'Nuevo reembolsable (se le factura al cliente)'}</h3>
      <fieldset disabled={guardando}>
        <div className="fila">
          <label>Fecha<input type="date" required min="2000-01-01" max="2099-12-31" value={r.fecha} onChange={set('fecha')} /></label>
          <label>Proveedor<input required value={r.proveedor} onChange={set('proveedor')} list="op-proveedores" /></label>
          <label>CUIT proveedor<input className="corto-monto" value={r.proveedor_cuit} onChange={set('proveedor_cuit')} placeholder="opcional" /></label>
          <label>Tipo<select value={r.tipo_comprobante} onChange={set('tipo_comprobante')}>{TIPOS_COMPROBANTE.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Número<input required value={r.numero} onChange={set('numero')} placeholder="00001-00000104" /></label>
          <label>Lo pagó<select value={r.pagado_por} onChange={set('pagado_por')}><option value="tm">Terra Mare</option><option value="aequora">Aequora</option></select></label>
          <label>Ítem<select value={r.item} onChange={set('item')}>{Object.entries(ITEMS).map(([k, n]) => <option key={k} value={k}>{k} · {n}</option>)}</select></label>
        </div>
        <datalist id="op-proveedores">{[...new Set(ctx.reembolsables.map((x) => x.proveedor))].map((p) => <option key={p} value={p} />)}</datalist>
        <div className="fila">
          <span className="etiqueta">Company Man</span>
          {ctx.personal.map((p) => (
            <label key={p.id} className="casilla"><input type="checkbox" checked={r.personas.includes(p.id)} onChange={() => togglePersona(p.id)} />{p.nombre}</label>
          ))}
        </div>
        <label className="ancho">Concepto<input value={r.concepto} onChange={set('concepto')} placeholder="Ej.: Pasaje aéreo BUE/RIO" /></label>
        <div className="fila">
          <label>Neto sin IVA (ARS)<input className="corto-monto num" required inputMode="decimal" value={r.neto_ars} onChange={set('neto_ars')} /></label>
          <label>IVA (ARS, informativo)<input className="corto-monto num" inputMode="decimal" value={r.iva_ars} onChange={set('iva_ars')} /></label>
          <label>Total (ARS)<input className="corto-monto num" inputMode="decimal" value={r.total_ars} onChange={set('total_ars')} /></label>
          <label className="casilla"><input type="checkbox" checked={r.tc_manual} onChange={(e) => setR({ ...r, tc_manual: e.target.checked })} />TC manual</label>
          {r.tc_manual && <label>TC<input className="corto-monto num" inputMode="decimal" value={r.tc} onChange={set('tc')} /></label>}
          <label>PDF del comprobante<input type="file" accept="application/pdf,image/*" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></label>
        </div>
      </fieldset>
      <p className="aviso">
        {conv.tc
          ? <>TC BNA divisa vendedor <strong>{fTc(conv.tc)}</strong>{conv.tc_fecha !== r.fecha && !r.tc_manual && <> (del {fecha(conv.tc_fecha)}, último hábil con dato)</>}
            {conv.provisorio && !r.tc_manual && <span className="chip alerta">provisorio: todavía no se publicó una cotización posterior</span>}
            {' '}→ <strong>USD {monto(conv.importe_usd)}</strong></>
          : r.fecha ? <span className="rojo">No hay cotización para esa fecha. Importala en Tipo de cambio o cargá el TC a mano.</span> : 'Elegí la fecha para calcular el TC.'}
      </p>
      {dup.exacto && <p className="aviso error">Ese comprobante ya está cargado: {dup.exacto.proveedor} {dup.exacto.tipo_comprobante} {dup.exacto.numero} del {fecha(dup.exacto.fecha)}.</p>}
      {dup.mismoNumero && <p className="aviso alerta-texto">Ojo: hay otro {dup.mismoNumero.tipo_comprobante} {dup.mismoNumero.numero} de "{dup.mismoNumero.proveedor}". Revisá que no sea el mismo.</p>}
      {error && <p className="aviso error">{error}</p>}
      <div className="fila-botones">
        <button disabled={guardando || bloqueado}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" className="secundario" onClick={alCerrar}>Cancelar</button>
      </div>
    </form>
  );
}

/** Sube (o reemplaza) solo el PDF: sirve también para comprobantes de un certificado ya presentado. */
export function SubirPdf({ ctx, r, tabla = 'op_reembolsables', carpeta = 'reembolsables', recargar = 'reembolsables' }) {
  const [subiendo, setSubiendo] = useState(false);
  async function elegir(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setSubiendo(true);
    try {
      const ruta = rutaArchivo(ctx.proyecto.id, carpeta, r.id.slice(0, 8), f.name);
      await subir(ruta, f);
      const u = await supabase.from(tabla).update({ archivo_ruta: ruta }).eq('id', r.id);
      if (u.error) throw u.error;
      if (r.archivo_ruta && r.archivo_ruta !== ruta) await borrarArchivo(r.archivo_ruta).catch(() => {});
      await ctx.recargar(recargar);
    } catch (err) {
      alert(`No se pudo subir el PDF: ${mensajeError(err)}`);
    } finally {
      setSubiendo(false);
    }
  }
  return (
    <label className="subir" title={r.archivo_ruta ? 'Reemplazar el PDF' : 'Subir el PDF del comprobante'}>
      <span className="boton-chico">{subiendo ? 'Subiendo…' : r.archivo_ruta ? 'Cambiar' : 'Subir PDF'}</span>
      <input type="file" accept="application/pdf,image/*" hidden disabled={subiendo} onChange={elegir} />
    </label>
  );
}

/** Tabla de comprobantes de un grupo (sin certificar o un certificado), con sus totales. */
function Grupo({ ctx, titulo, subtitulo, lista, nombres, congelado, setEditando, borrar }) {
  const t = totalesReembolsables(lista, ctx.proyecto.fee_pct);
  return (
    <div className="grupo-reemb">
      <h3>{titulo} {subtitulo && <span className="ayuda">{subtitulo}</span>}</h3>
      {!lista.length ? <div className="vacio">No hay comprobantes.</div> : (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>Fecha</th><th>Proveedor</th><th>Comprobante</th><th>Ítem</th><th>Company Man</th><th>Concepto</th>
                <th className="num">Neto ARS</th><th className="num">IVA ARS</th><th className="num">TC BNA</th><th className="num">Neto USD</th><th>PDF</th><th />
              </tr>
            </thead>
            <tbody>
              {lista.map((r) => (
                <tr key={r.id}>
                  <td>{fecha(r.fecha)}</td>
                  <td>{r.proveedor}</td>
                  <td className="mono">{r.tipo_comprobante} {r.numero}</td>
                  <td title={ITEMS[r.item]}>{r.item}</td>
                  <td>{(r.personas ?? []).map((id) => nombres.get(id) ?? '?').join(' / ') || '—'}</td>
                  <td className="una-linea">{r.concepto}</td>
                  <td className="num">{monto(r.neto_ars)}</td>
                  <td className="num">{monto(r.iva_ars)}</td>
                  <td className="num">{fTc(r.tc)}{r.tc_fecha && r.tc_fecha !== r.fecha && <div className="ayuda">del {fecha(r.tc_fecha)}</div>}{r.tc_manual && <div className="ayuda">manual</div>}</td>
                  <td className="num fuerte">{monto(r.importe_usd)}</td>
                  <td className="adjuntos">
                    {r.archivo_ruta ? <button className="enlace" onClick={() => abrir(r.archivo_ruta)}>📎 Ver</button> : <span className="rojo ayuda">Falta</span>}
                    {ctx.editor && <SubirPdf ctx={ctx} r={r} />}
                  </td>
                  <td className="acciones">
                    {ctx.editor && !congelado(r) && <>
                      <button className="terciario chico" onClick={() => setEditando({ ...r })}>Editar</button>
                      <button className="terciario chico peligro" onClick={() => borrar(r)}>Borrar</button>
                    </>}
                  </td>
                </tr>
              ))}
              <tr className="subtotal">
                <td colSpan={6}>Total netos de IVA</td>
                <td className="num">{monto(t.netoArs)}</td><td /><td />
                <td className="num">{monto(t.usd)}</td><td colSpan={2} />
              </tr>
              <tr className="subtotal">
                <td colSpan={9}>Fee Terra Mare {pct(ctx.proyecto.fee_pct)} sobre reembolsables netos de IVA</td>
                <td className="num">{monto(t.fee)}</td><td colSpan={2} />
              </tr>
              <tr className="total">
                <td colSpan={9}>Total reembolsables + fee</td>
                <td className="num">{monto(t.total)}</td><td colSpan={2} />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Reembolsables({ ctx }) {
  const [editando, setEditando] = useState(null);
  const certs = useMemo(() => new Map(ctx.certificados.map((c) => [c.id, c])), [ctx.certificados]);
  const nombres = useMemo(() => new Map(ctx.personal.map((p) => [p.id, p.nombre])), [ctx.personal]);
  const pend = ctx.reembolsables.filter((r) => !r.certificado_id);
  const tPend = totalesReembolsables(pend, ctx.proyecto.fee_pct);
  const congelado = (r) => r.certificado_id && certs.get(r.certificado_id)?.estado !== 'borrador';
  // Un grupo por certificado, el más reciente arriba.
  const porCert = [...ctx.certificados].sort((a, b) => b.numero - a.numero)
    .map((c) => ({ c, lista: ctx.reembolsables.filter((r) => r.certificado_id === c.id) }));

  async function borrar(r) {
    if (!confirm(`¿Borrar ${r.tipo_comprobante} ${r.numero} de ${r.proveedor}? No se puede deshacer.`)) return;
    try {
      const d = await supabase.from('op_reembolsables').delete().eq('id', r.id);
      if (d.error) throw d.error;
      if (r.archivo_ruta) await borrarArchivo(r.archivo_ruta).catch(() => {});
      await ctx.recargar('reembolsables');
    } catch (e) {
      alert(`No se pudo borrar: ${mensajeError(e)}`);
    }
  }
  const comunes = { ctx, nombres, congelado, setEditando, borrar };

  return (
    <section>
      <div className="kpis">
        <div className="kpi"><span className="etiqueta">Sin certificar · netos</span><span className="kpi-valor mono">USD {monto(tPend.usd)}</span><span className="ayuda">{pend.length} comprobante{pend.length === 1 ? '' : 's'} · ARS {monto(tPend.netoArs)}</span></div>
        <div className="kpi"><span className="etiqueta">Fee TM {pct(ctx.proyecto.fee_pct)}</span><span className="kpi-valor mono">USD {monto(tPend.fee)}</span></div>
        <div className="kpi fuerte"><span className="etiqueta">Reembolsables + fee a certificar</span><span className="kpi-valor mono">USD {monto(tPend.total)}</span></div>
        {ctx.editor && !editando && <div className="kpi-accion"><button onClick={() => setEditando({})}>+ Comprobante</button></div>}
      </div>
      {editando && <FormReembolsable key={editando.id ?? 'nuevo'} ctx={ctx} inicial={editando} alCerrar={() => setEditando(null)} />}

      <Grupo {...comunes} titulo="Sin certificar" subtitulo="entran en el próximo certificado" lista={pend} />
      {porCert.map(({ c, lista }) => (
        <Grupo key={c.id} {...comunes} lista={lista}
          titulo={`Cert. N.º ${c.numero}`}
          subtitulo={`${fecha(c.desde)} al ${fecha(c.hasta)} · ${ESTADO_NOMBRE[c.estado]}${c.total_reembolsables != null ? ` · certificado USD ${monto(Number(c.total_reembolsables) + Number(c.fee ?? 0))} con fee` : ''}`} />
      ))}
      <p className="ayuda">Se certifican netos de IVA y en USD: cada comprobante al BNA divisa vendedor de su fecha (o del último día hábil anterior), ROUND(neto / TC, 2). El fee es ROUND(total USD × {pct(ctx.proyecto.fee_pct)}, 2).</p>
    </section>
  );
}
