import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { fecha, mensajeError, monto, pct, tc as fTc } from '../lib/formato.js';
import { ITEMS, totalesReembolsables } from '../lib/calculo/reembolsables.js';
import { EMPRESAS, aTrasladar, claveDeCosto } from '../lib/calculo/repartija.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';
import { filasResumen } from '../lib/proyecto.js';
import { COLUMNAS, gastosPorPersona } from '../lib/calculo/porPersona.js';
import { sumar } from '../lib/calculo/fechas.js';
import { abrir, borrarArchivo } from '../lib/archivos.js';
import { FormReembolsable, SubirPdf } from './Reembolsables.jsx';
import { FormCosto } from './Costos.jsx';

const PROXIMO = 'proximo';
const COLUMNA_NOMBRE = { ...ITEMS, interno: 'Costos internos' };
const plural = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`;

/**
 * Reembolsables y costos internos juntos, en un bucket por certificado.
 * Reembolsable: se le factura al cliente en ese certificado (con fee); quien lo pagó se lo queda (o TM se lo devuelve a Aequora).
 * Costo interno: no se factura; quien lo pagó y a quién le correspondía definen el traslado entre TM y Aequora.
 */
export default function Gastos({ ctx }) {
  const [editando, setEditando] = useState(null); // { tipo: 'r' | 'c', fila }
  const [ocupado, setOcupado] = useState(null);
  const formulario = useRef(null);
  const filaEditada = useRef(null);
  const [vista, setVista] = useState('persona'); // 'persona' | 'fecha'

  // El formulario está arriba de la lista: al editar una fila de más abajo hay que llevar la pantalla hasta él, y al cerrarlo volver a la fila.
  useEffect(() => {
    if (editando) formulario.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (filaEditada.current) {
      if (filaEditada.current.isConnected) filaEditada.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      filaEditada.current = null;
    }
  }, [editando]);
  const editar = (tipo, fila) => (e) => {
    filaEditada.current = e.currentTarget.closest('tr');
    setEditando({ tipo, fila: { ...fila } });
  };

  const certs = useMemo(() => new Map(ctx.certificados.map((c) => [c.id, c])), [ctx.certificados]);
  const nombres = useMemo(() => new Map(ctx.personal.map((p) => [p.id, p.nombre])), [ctx.personal]);
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const feePct = ctx.proyecto.fee_pct;

  const buckets = useMemo(() => {
    const b = new Map([[PROXIMO, { clave: PROXIMO, cert: null, r: [], c: [] }]]);
    for (const c of [...ctx.certificados].sort((x, y) => y.numero - x.numero)) b.set(c.id, { clave: c.id, cert: c, r: [], c: [] });
    for (const r of ctx.reembolsables) b.get(r.certificado_id ?? PROXIMO)?.r.push(r);
    for (const c of ctx.costos ?? []) {
      const k = claveDeCosto(c, filas);
      b.get(k && b.has(k) ? k : PROXIMO).c.push(c);
    }
    for (const x of b.values()) { x.r.sort((a, z) => a.fecha.localeCompare(z.fecha)); x.c.sort((a, z) => a.fecha.localeCompare(z.fecha)); }
    return [...b.values()];
  }, [ctx.certificados, ctx.reembolsables, ctx.costos, filas]);

  const congelado = (r) => r.certificado_id && certs.get(r.certificado_id)?.estado !== 'borrador';

  async function accion(clave, fn) {
    setOcupado(clave);
    try { await fn(); } catch (e) { alert(mensajeError(e)); } finally { setOcupado(null); }
  }

  const cambiarPagador = (r, valor) => accion(`p${r.id}`, async () => {
    const u = await supabase.from('op_reembolsables').update({ pagado_por: valor }).eq('id', r.id);
    if (u.error) throw u.error;
    await ctx.recargar('reembolsables');
  });

  const borrar = (tipo, x) => accion(`b${x.id}`, async () => {
    if (!confirm(`¿Borrar ${tipo === 'r' ? `${x.tipo_comprobante} ${x.numero} de ${x.proveedor}` : `"${x.concepto}"`}? No se puede deshacer.`)) return;
    const d = await supabase.from(tipo === 'r' ? 'op_reembolsables' : 'op_costos').delete().eq('id', x.id);
    if (d.error) throw d.error;
    if (x.archivo_ruta) await borrarArchivo(x.archivo_ruta).catch(() => {});
    await ctx.recargar(tipo === 'r' ? 'reembolsables' : 'costos');
  });

  // Cambiar la clasificación: crea el comprobante en la otra tabla (con el mismo PDF) y borra el original.
  const aCosto = (r) => accion(`x${r.id}`, async () => {
    if (!confirm(`¿Pasar ${r.proveedor} ${r.numero} a costo interno? Deja de facturarse al cliente.`)) return;
    const ins = await supabase.from('op_costos').insert({
      proyecto_id: ctx.proyecto.id, fecha: r.fecha, concepto: r.concepto || ITEMS[r.item] || 'Gasto', proveedor: r.proveedor,
      comprobante: `${r.tipo_comprobante} ${r.numero}`, moneda: 'ARS', importe: r.neto_ars, tc: r.tc, tc_fecha: r.tc_fecha, tc_manual: r.tc_manual,
      importe_usd: r.importe_usd, pagado_por: r.pagado_por ?? 'tm', a_cargo_de: 'tm', archivo_ruta: r.archivo_ruta,
    });
    if (ins.error) throw ins.error;
    const d = await supabase.from('op_reembolsables').delete().eq('id', r.id);
    if (d.error) throw d.error;
    await ctx.recargar('reembolsables', 'costos');
  });
  const aReembolsable = (c) => accion(`x${c.id}`, async () => {
    if (c.moneda !== 'ARS') throw new Error('Los reembolsables se cargan en pesos: este costo está en dólares.');
    if (!confirm(`¿Pasar "${c.concepto}" a reembolsable? Se le va a facturar al cliente en el próximo certificado.`)) return;
    const partes = c.comprobante.trim().match(/^(FC [ABCE]|NC [AB]|Ticket)\s+(.+)$/i);
    const ins = await supabase.from('op_reembolsables').insert({
      proyecto_id: ctx.proyecto.id, fecha: c.fecha, proveedor: c.proveedor || 'Sin proveedor', tipo_comprobante: partes ? partes[1].toUpperCase().replace('TICKET', 'Ticket') : 'Otro',
      numero: partes ? partes[2] : (c.comprobante.trim() || `s/n ${c.id.slice(0, 8)}`), item: 'R1', concepto: c.concepto, neto_ars: c.importe,
      tc: c.tc, tc_fecha: c.tc_fecha, tc_manual: c.tc_manual, importe_usd: c.importe_usd, pagado_por: c.pagado_por, archivo_ruta: c.archivo_ruta, clave: '',
    });
    if (ins.error) throw ins.error;
    const d = await supabase.from('op_costos').delete().eq('id', c.id);
    if (d.error) throw d.error;
    await ctx.recargar('reembolsables', 'costos');
  });

  const pend = buckets[0];
  const tPend = totalesReembolsables(pend.r, feePct);
  const todos = [
    ...ctx.reembolsables.map((x) => ({ tipo: 'r', x })),
    ...(ctx.costos ?? []).map((x) => ({ tipo: 'c', x })),
  ].sort((a, b) => a.x.fecha.localeCompare(b.x.fecha) || a.tipo.localeCompare(b.tipo));
  const tTodos = totalesReembolsables(ctx.reembolsables, feePct);
  const certVmos = (r) => {
    const c = r.certificado_id ? certs.get(r.certificado_id) : null;
    return c ? <>N.º {c.numero}<div className="ayuda">{ESTADO_NOMBRE[c.estado]}</div></> : <span className="chip alerta">Sin certificar</span>;
  };

  /** Fila de un comprobante. `nota` va debajo del concepto (solo en la vista por persona). */
  const filaGasto = ({ tipo, x }, nota = null) => {
    const r = x; const c = x;
    return tipo === 'r' ? (
        <tr key={`r${r.id}`}>
          <td>{fecha(r.fecha)}</td>
          <td>{certVmos(r)}</td>
          <td><span className="chip">Reembolsable {r.item}</span><div className="ayuda">{ITEMS[r.item]}</div></td>
          <td>{r.proveedor}<div className="ayuda mono">{r.tipo_comprobante} {r.numero}</div></td>
          <td className="una-linea">{r.concepto}{(r.personas ?? []).length > 0 && <div className="ayuda">{r.personas.map((id) => nombres.get(id) ?? '?').join(' / ')}</div>}{nota}</td>
          <td className="num">ARS {monto(r.neto_ars)}</td>
          <td className="num">{fTc(r.tc)}</td>
          <td className="num fuerte">{monto(r.importe_usd)}</td>
          <td>
            {ctx.editor
              ? <select value={r.pagado_por ?? 'tm'} disabled={!!ocupado} onChange={(e) => cambiarPagador(r, e.target.value)}>{Object.entries(EMPRESAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
              : EMPRESAS[r.pagado_por ?? 'tm']}
          </td>
          <td>Cliente (se factura){r.pagado_por === 'aequora' && <div className="ayuda">TM se lo devuelve a Aequora</div>}</td>
          <td className="adjuntos">
            {r.archivo_ruta ? <button className="enlace" onClick={() => abrir(r.archivo_ruta)}>📎 Ver</button> : <span className="rojo ayuda">Falta</span>}
            {ctx.editor && <SubirPdf ctx={ctx} r={r} />}
          </td>
          <td className="acciones">
            {ctx.editor && !congelado(r) && <>
              <button className="terciario chico" onClick={editar('r', r)}>Editar</button>
              {!r.certificado_id && <button className="terciario chico" disabled={!!ocupado} onClick={() => aCosto(r)}>→ Costo interno</button>}
              <button className="terciario chico peligro" disabled={!!ocupado} onClick={() => borrar('r', r)}>Borrar</button>
            </>}
          </td>
        </tr>
    ) : (
        <tr key={`c${c.id}`}>
          <td>{fecha(c.fecha)}</td>
          <td className="ayuda">—</td>
          <td><span className="chip alerta">Costo interno</span></td>
          <td>{c.proveedor}<div className="ayuda mono">{c.comprobante}</div></td>
          <td className="una-linea">{c.concepto}{c.notas && <div className="ayuda">{c.notas}</div>}{nota}</td>
          <td className="num">{c.moneda} {monto(c.importe)}</td>
          <td className="num">{c.moneda === 'ARS' ? fTc(c.tc) : ''}</td>
          <td className="num fuerte">{monto(c.importe_usd)}</td>
          <td>{EMPRESAS[c.pagado_por]}</td>
          <td>
            {EMPRESAS[c.a_cargo_de]}
            {c.pagado_por !== c.a_cargo_de && <div className="ayuda">{c.pagado_por === 'tm' ? 'se le descuenta a Aequora' : 'se le suma a Aequora'}: {monto(aTrasladar(c))}{Number(c.recargo_pct) > 0 ? ` (+${pct(c.recargo_pct)})` : ''}</div>}
          </td>
          <td className="adjuntos">
            {c.archivo_ruta ? <button className="enlace" onClick={() => abrir(c.archivo_ruta)}>📎 Ver</button> : ''}
            {ctx.editor && <SubirPdf ctx={ctx} r={c} tabla="op_costos" carpeta="costos" recargar="costos" />}
          </td>
          <td className="acciones">
            {ctx.editor && <>
              <button className="terciario chico" onClick={editar('c', c)}>Editar</button>
              {c.moneda === 'ARS' && <button className="terciario chico" disabled={!!ocupado} onClick={() => aReembolsable(c)}>→ Reembolsable</button>}
              <button className="terciario chico peligro" disabled={!!ocupado} onClick={() => borrar('c', c)}>Borrar</button>
            </>}
          </td>
        </tr>
    );
  };

  const tablaGastos = (contenido) => (
    <div className="tabla-scroll">
      <table className="tabla">
        <thead>
          <tr>
            <th>Fecha</th><th>Certificado VMOS</th><th>Clasificación</th><th>Proveedor / comprobante</th><th>Concepto</th>
            <th className="num">Neto</th><th className="num">TC</th><th className="num">USD</th>
            <th>Lo pagó</th><th>Le corresponde a</th><th>PDF</th><th />
          </tr>
        </thead>
        <tbody>{contenido}</tbody>
      </table>
    </div>
  );

  const notaPersona = (g, personaId) => {
    const otras = personaId ? g.ids.filter((id) => id !== personaId) : [];
    if (otras.length) return <div className="ayuda alerta-texto">Compartido con {otras.map((id) => nombres.get(id)).join(' y ')}: no suma en este subtotal</div>;
    return g.deducida ? <div className="ayuda">Persona según el concepto</div> : null;
  };

  const porPersona = () => {
    const g = gastosPorPersona(todos, ctx.personal);
    const cols = COLUMNAS.filter((k) => k !== 'interno' || ctx.editor);
    const celda = (c, comp) => (
      <>
        {c.cantidad ? monto(c.usd) : comp?.cantidad ? '' : <span className="ayuda">—</span>}
        {c.cantidad > 0 && <div className="ayuda">{plural(c.cantidad, 'comprobante')}</div>}
        {comp?.cantidad > 0 && <div className="ayuda alerta-texto">+ {plural(comp.cantidad, 'compartido')}</div>}
      </>
    );
    const filaCuadro = (clave, nombre, x, comp, clase) => (
      <tr key={clave} className={clase}>
        <td>{nombre}</td>
        {cols.map((k) => <td key={k} className="num">{celda(x.columnas[k], comp?.[k])}</td>)}
        <td className="num fuerte">{monto(x.usd)}</td>
      </tr>
    );
    const grupo = (clave, titulo, lista, x, personaId) => (
      <div className="grupo-reemb" key={clave}>
        <h3>{titulo} <span className="ayuda">USD {monto(x.usd)} · {plural(x.gastos.length, 'comprobante')}{lista.length > x.gastos.length ? ` + ${plural(lista.length - x.gastos.length, 'compartido')}` : ''}</span></h3>
        {lista.length ? tablaGastos(lista.map((y) => filaGasto(y, notaPersona(y, personaId)))) : <div className="vacio">No tiene gastos cargados.</div>}
      </div>
    );
    return (
      <>
        <div className="tabla-scroll">
          <table className="tabla cuadro-personas">
            <thead><tr><th>Company Man</th>{cols.map((k) => <th key={k} className="num">{COLUMNA_NOMBRE[k]}</th>)}<th className="num">Total USD</th></tr></thead>
            <tbody>
              {g.personas.map((p) => filaCuadro(p.persona.id, p.persona.nombre, p, p.columnasCompartidas))}
              {g.compartidos.gastos.length > 0 && filaCuadro('compartidos', 'Compartidos entre varias personas', g.compartidos)}
              {g.sinPersona.gastos.length > 0 && filaCuadro('sin', <span className="alerta-texto">Sin persona asignada</span>, g.sinPersona)}
              {filaCuadro('total', 'Total del proyecto (sin fee)', g.total, null, 'subtotal')}
            </tbody>
          </table>
        </div>
        {g.personas.map((p) => grupo(p.persona.id, p.persona.nombre,
          [...p.gastos, ...p.compartidos].sort((a, b) => a.x.fecha.localeCompare(b.x.fecha)), p, p.persona.id))}
        {g.sinPersona.gastos.length > 0 && grupo('sin', 'Sin persona asignada', g.sinPersona.gastos, g.sinPersona)}
      </>
    );
  };

  return (
    <section>
      <div className="kpis">
        <div className="kpi"><span className="etiqueta">Reembolsables sin certificar</span><span className="kpi-valor mono">USD {monto(tPend.usd)}</span><span className="ayuda">{pend.r.length} comprobante{pend.r.length === 1 ? '' : 's'} · con fee USD {monto(tPend.total)}</span></div>
        {ctx.editor && <div className="kpi"><span className="etiqueta">Costos internos</span><span className="kpi-valor mono">USD {monto(sumar(ctx.costos ?? [], (c) => c.importe_usd))}</span><span className="ayuda">{(ctx.costos ?? []).length} comprobante{(ctx.costos ?? []).length === 1 ? '' : 's'} · no se certifican</span></div>}
        {ctx.editor && !editando && (
          <div className="kpi-accion fila-botones">
            <button onClick={() => setEditando({ tipo: 'r', fila: {} })}>+ Reembolsable</button>
            <button className="secundario" onClick={() => setEditando({ tipo: 'c', fila: {} })}>+ Costo interno</button>
          </div>
        )}
      </div>
      <div ref={formulario}>
        {editando?.tipo === 'r' && <FormReembolsable key={editando.fila.id ?? 'nuevo-r'} ctx={ctx} inicial={editando.fila} alCerrar={() => setEditando(null)} />}
        {editando?.tipo === 'c' && <FormCosto key={editando.fila.id ?? 'nuevo-c'} ctx={ctx} inicial={editando.fila} alCerrar={() => setEditando(null)} />}
      </div>

      {!todos.length ? <div className="vacio">Todavía no hay gastos cargados.</div> : (
        <>
          <div className="selector-vista">
            <button type="button" className={vista === 'persona' ? 'activa' : ''} onClick={() => setVista('persona')}>Por persona</button>
            <button type="button" className={vista === 'fecha' ? 'activa' : ''} onClick={() => setVista('fecha')}>Por fecha</button>
          </div>
          {vista === 'persona' ? porPersona() : tablaGastos(todos.map((g) => filaGasto(g)))}
        </>
      )}
      <div className="totales-bucket">
        <span>Reembolsables: <strong>USD {monto(tTodos.usd)}</strong> + fee {pct(feePct)} {monto(tTodos.fee)} = <strong>{monto(tTodos.total)}</strong> a facturar al cliente</span>
        {ctx.editor && (ctx.costos ?? []).length > 0 && <span>Costos internos: <strong>USD {monto(sumar(ctx.costos, (c) => c.importe_usd))}</strong></span>}
      </div>
      <p className="ayuda">
        Reembolsable: se le factura al cliente neto de IVA en USD (BNA divisa vendedor de su fecha) más el fee de {pct(feePct)}; entra en el próximo certificado (al certificar podés dejarlo para el siguiente).
        Si lo pagó Aequora, TM se lo devuelve al costo y el fee queda para TM.
        Costo interno: no se certifica ni se factura; si lo pagó una empresa y le correspondía a la otra, se traslada en la repartija con el recargo que elijas.
      </p>
    </section>
  );
}
