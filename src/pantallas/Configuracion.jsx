import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError, monto } from '../lib/formato.js';
import { tarifaVigente } from '../lib/calculo/certificacion.js';
import { aequoraDia, parametrosVigentes, tarifaCM } from '../lib/calculo/costos.js';
import { round2 } from '../lib/calculo/fechas.js';
import { rutaArchivo, subir, urlFirmada, borrarArchivo } from '../lib/archivos.js';
import { abrir } from '../lib/archivos.js';
import { opcionesXubio } from '../lib/xubio.js';

const CATEGORIAS = [['local', 'Local'], ['extranjero', 'Extranjero']];
const CONCEPTOS = [['offshore', 'Offshore'], ['mob_demob', 'Mob / Demob'], ['overlap', 'Overlap'], ['standby', 'Standby']];
const CONDICION = [['', 'Sin dato'], ['RI', 'Responsable Inscripto'], ['monotributo', 'Monotributo'], ['exterior', 'Exterior']];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function DatosProyecto({ ctx }) {
  const p = ctx.proyecto;
  const d = p.datos ?? {};
  const inicial = () => ({
    nombre: p.nombre ?? '', cliente: p.cliente ?? '', cliente_cuit: p.cliente_cuit ?? '', contrato_nro: p.contrato_nro ?? '', pedido_nro: p.pedido_nro ?? '',
    moneda: p.moneda ?? 'USD', fecha_inicio: p.fecha_inicio ?? '', estado: p.estado ?? 'activo', representante_comitente: p.representante_comitente ?? '',
    fee_pct: p.fee_pct != null ? String(Number(p.fee_pct) * 100) : '', precio_referencia: p.precio_referencia != null ? String(p.precio_referencia) : '',
    contactos: (p.contactos ?? []).map((c) => [c.nombre, c.rol].filter(Boolean).join(' — ')).join('\n'),
    emisor: d.emisor ?? '', emisor_cuit: d.emisor_cuit ?? '', mail_facturas: d.mail_facturas ?? '', firmante: d.firmante ?? '',
    proyecto_cliente: d.proyecto_cliente ?? '', plazo_pago_dias: String(d.plazo_pago_dias ?? 30), dias_pago: d.dias_pago ?? [1, 4],
    clausula_factura: d.clausula_factura ?? '', firma_cliente: d.firma_cliente ?? '', referencia_fee: d.referencia_fee ?? '',
    referencia_reembolsables: d.referencia_reembolsables ?? '',
  });
  const [f, setF] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function guardar(e) {
    e.preventDefault();
    setGuardando(true);
    setAviso(null);
    try {
      const fee = aNumero(f.fee_pct);
      const r = await supabase.from('op_proyectos').update({
        nombre: f.nombre.trim(), cliente: f.cliente.trim(), cliente_cuit: f.cliente_cuit.trim(), contrato_nro: f.contrato_nro.trim(), pedido_nro: f.pedido_nro.trim(),
        moneda: f.moneda, fecha_inicio: f.fecha_inicio || null, estado: f.estado, representante_comitente: f.representante_comitente.trim(),
        fee_pct: fee != null ? Math.round(fee * 100) / 10000 : 0, precio_referencia: aNumero(f.precio_referencia),
        contactos: f.contactos.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [nombre, ...rol] = l.split(/\s+[—-]\s+/); return { nombre: nombre.trim(), rol: rol.join(' — ').trim() }; }),
        datos: {
          ...d, emisor: f.emisor.trim(), emisor_cuit: f.emisor_cuit.trim(), mail_facturas: f.mail_facturas.trim(), firmante: f.firmante.trim(),
          proyecto_cliente: f.proyecto_cliente.trim(), plazo_pago_dias: aNumero(f.plazo_pago_dias) ?? 30, dias_pago: f.dias_pago, clausula_factura: f.clausula_factura.trim(),
          firma_cliente: f.firma_cliente.trim(), referencia_fee: f.referencia_fee.trim(), referencia_reembolsables: f.referencia_reembolsables.trim(),
        },
      }).eq('id', p.id);
      if (r.error) throw r.error;
      await ctx.recargar('proyecto');
      setAviso({ ok: true, texto: 'Guardado.' });
    } catch (err) {
      setAviso({ ok: false, texto: mensajeError(err) });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>Datos del proyecto y del contrato</h3>
      <fieldset disabled={guardando}>
        <div className="rejilla">
          <label>Nombre<input required value={f.nombre} onChange={set('nombre')} /></label>
          <label>Estado<select value={f.estado} onChange={set('estado')}><option value="activo">Activo</option><option value="pausado">Pausado</option><option value="cerrado">Cerrado</option></select></label>
          <label>Cliente<input value={f.cliente} onChange={set('cliente')} /></label>
          <label>CUIT del cliente<input value={f.cliente_cuit} onChange={set('cliente_cuit')} /></label>
          <label>Contrato N.º<input value={f.contrato_nro} onChange={set('contrato_nro')} /></label>
          <label>Pedido N.º<input value={f.pedido_nro} onChange={set('pedido_nro')} /></label>
          <label>Moneda del contrato<select value={f.moneda} onChange={set('moneda')}><option>USD</option><option>ARS</option></select></label>
          <label>Inicio<input type="date" value={f.fecha_inicio} onChange={set('fecha_inicio')} /></label>
          <label>Representante del comitente<input value={f.representante_comitente} onChange={set('representante_comitente')} /></label>
          <label>Fee sobre reembolsables (%)<input inputMode="decimal" value={f.fee_pct} onChange={set('fee_pct')} /></label>
          <label>Precio de referencia (USD)<input inputMode="decimal" value={f.precio_referencia} onChange={set('precio_referencia')} /></label>
          <label>Proyecto (como figura en el certificado)<input value={f.proyecto_cliente} onChange={set('proyecto_cliente')} /></label>
          <label>Firma del cliente en el certificado<input value={f.firma_cliente} onChange={set('firma_cliente')} placeholder="Si queda vacío, el nombre del cliente" /></label>
          <label>Referencia contractual del fee<input value={f.referencia_fee} onChange={set('referencia_fee')} placeholder="Ej.: Art. 6.6" /></label>
          <label>Referencia contractual de reembolsables<input value={f.referencia_reembolsables} onChange={set('referencia_reembolsables')} placeholder="Ej.: Contrato Art. 6.6 y Anexo XXVI" /></label>
        </div>
        <label className="ancho">Contactos (uno por renglón: Nombre — rol)<textarea rows={3} value={f.contactos} onChange={set('contactos')} /></label>
        <h3>Facturación y cobro</h3>
        <div className="rejilla">
          <label>Emisor<input value={f.emisor} onChange={set('emisor')} /></label>
          <label>CUIT emisor<input value={f.emisor_cuit} onChange={set('emisor_cuit')} /></label>
          <label>Mail de recepción de facturas<input type="email" value={f.mail_facturas} onChange={set('mail_facturas')} /></label>
          <label>Firmante (apoderado)<input value={f.firmante} onChange={set('firmante')} /></label>
          <label>Plazo de pago (días corridos)<input inputMode="numeric" value={f.plazo_pago_dias} onChange={set('plazo_pago_dias')} /></label>
        </div>
        <div className="fila">
          <span className="etiqueta">Días de pago del cliente</span>
          {DIAS.map((n, i) => (
            <label key={n} className="casilla"><input type="checkbox" checked={f.dias_pago.includes(i)}
              onChange={() => setF({ ...f, dias_pago: f.dias_pago.includes(i) ? f.dias_pago.filter((x) => x !== i) : [...f.dias_pago, i].sort() })} />{n}</label>
          ))}
        </div>
        <label className="ancho">Cláusula para las observaciones de la factura<textarea rows={2} value={f.clausula_factura} onChange={set('clausula_factura')} placeholder="Texto del Art. 6.7 del contrato" /></label>
      </fieldset>
      {aviso && <p className={`aviso ${aviso.ok ? 'ok' : 'error'}`}>{aviso.texto}</p>}
      <div className="fila-botones"><button disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar datos'}</button></div>
    </form>
  );
}

function Imagen({ ctx, titulo, ayuda, ruta, carpeta, guardarRuta, clase }) {
  const [url, setUrl] = useState(null);
  const [subiendo, setSubiendo] = useState(false);
  useEffect(() => {
    let vivo = true;
    if (!ruta) { setUrl(null); return undefined; }
    urlFirmada(ruta).then((u) => { if (vivo) setUrl(u); }).catch(() => { if (vivo) setUrl(null); });
    return () => { vivo = false; };
  }, [ruta]);

  async function elegir(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/\.(png|jpe?g)$/i.test(f.name)) { alert('Tiene que ser una imagen PNG o JPG.'); return; }
    setSubiendo(true);
    try {
      const nueva = rutaArchivo(ctx.proyecto.id, carpeta, Date.now().toString(36), f.name);
      await subir(nueva, f);
      await guardarRuta(nueva);
      if (ruta) await borrarArchivo(ruta).catch(() => {});
      await ctx.recargar('proyecto');
    } catch (err) {
      alert(`No se pudo subir la imagen: ${mensajeError(err)}`);
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <section>
      <h3>{titulo}</h3>
      <p className="aviso">{ayuda}</p>
      <div className="fila">
        {url ? <img className={clase} src={url} alt={titulo} /> : <span className="aviso rojo">Sin imagen cargada.</span>}
        <label className="subir"><span className="boton-chico">{subiendo ? 'Subiendo…' : url ? 'Cambiar imagen' : 'Subir imagen'}</span><input type="file" accept="image/png,image/jpeg" hidden disabled={subiendo} onChange={elegir} /></label>
      </div>
    </section>
  );
}

function Firma({ ctx }) {
  const p = ctx.proyecto;
  const guardarRuta = async (ruta) => {
    const r = await supabase.from('op_proyectos').update({ firma_ruta: ruta }).eq('id', p.id);
    if (r.error) throw r.error;
  };
  return <Imagen ctx={ctx} titulo="Firma del apoderado" carpeta="firma" ruta={p.firma_ruta} guardarRuta={guardarRuta} clase="firma"
    ayuda={`Imagen (PNG con fondo transparente, idealmente) que va sobre "FIRMA ${(p.datos?.emisor || 'Terra Mare Services SA').toUpperCase()}" en el certificado.`} />;
}

function LogoCliente({ ctx }) {
  const p = ctx.proyecto;
  const guardarRuta = async (ruta) => {
    const r = await supabase.from('op_proyectos').update({ datos: { ...(p.datos ?? {}), logo_ruta: ruta } }).eq('id', p.id);
    if (r.error) throw r.error;
  };
  return <Imagen ctx={ctx} titulo="Logo del cliente" carpeta="logo" ruta={p.datos?.logo_ruta} guardarRuta={guardarRuta} clase="firma"
    ayuda="Va arriba a la derecha del Resumen del certificado, como en el formato del cliente. Es opcional." />;
}

function Pedido({ ctx }) {
  const p = ctx.proyecto;
  const ruta = p.datos?.pedido_ruta;
  const [subiendo, setSubiendo] = useState(false);
  async function elegir(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setSubiendo(true);
    try {
      const nueva = await subir(rutaArchivo(p.id, 'pedido', Date.now().toString(36), f.name), f);
      const r = await supabase.from('op_proyectos').update({ datos: { ...(p.datos ?? {}), pedido_ruta: nueva } }).eq('id', p.id);
      if (r.error) throw r.error;
      if (ruta) await borrarArchivo(ruta).catch(() => {});
      await ctx.recargar('proyecto');
    } catch (err) {
      alert(`No se pudo subir el pedido: ${mensajeError(err)}`);
    } finally {
      setSubiendo(false);
    }
  }
  return (
    <section>
      <h3>Pedido del cliente</h3>
      <p className="aviso">PDF del pedido{p.pedido_nro ? ` N.º ${p.pedido_nro}` : ''}: va adjunto en cada mail de envío de factura.</p>
      <div className="fila">
        {ruta ? <button type="button" className="enlace" onClick={() => abrir(ruta)}>Ver pedido</button> : <span className="aviso rojo">Sin PDF cargado.</span>}
        <label className="subir"><span className="boton-chico">{subiendo ? 'Subiendo…' : ruta ? 'Cambiar PDF' : 'Subir PDF'}</span><input type="file" accept="application/pdf" hidden disabled={subiendo} onChange={elegir} /></label>
      </div>
    </section>
  );
}

const CAMPOS_XUBIO = [['cliente', 'Cliente', 'clientes'], ['producto', 'Producto de venta', 'productos'], ['puntoVenta', 'Punto de venta', 'puntosDeVenta'], ['centroDeCosto', 'Centro de costo (opcional)', 'centrosDeCosto'], ['moneda', 'Moneda (dólar)', 'monedas']];

function Xubio({ ctx }) {
  const p = ctx.proyecto;
  const actual = p.datos?.xubio ?? {};
  const [opciones, setOpciones] = useState(null);
  const [elegidos, setElegidos] = useState(actual);
  const [estado, setEstado] = useState(null); // { ocupado } | { error } | { ok }

  async function traer() {
    setEstado({ ocupado: 'Consultando Xubio…' });
    try {
      setOpciones(await opcionesXubio());
      setEstado(null);
    } catch (e) {
      setEstado({ error: mensajeError(e) });
    }
  }
  async function guardar() {
    setEstado({ ocupado: 'Guardando…' });
    try {
      const r = await supabase.from('op_proyectos').update({ datos: { ...(p.datos ?? {}), xubio: elegidos } }).eq('id', p.id);
      if (r.error) throw r.error;
      await ctx.recargar('proyecto');
      setEstado({ ok: 'Guardado.' });
    } catch (e) {
      setEstado({ error: mensajeError(e) });
    }
  }
  const elegir = (campo, listaNombre) => (e) => {
    const x = opciones[listaNombre].find((o) => String(o.id) === e.target.value);
    setElegidos({ ...elegidos, [campo]: x ? { id: x.id, nombre: x.nombre } : null });
  };

  return (
    <section>
      <h3>Xubio</h3>
      <p className="aviso">Para crear desde Seguimiento el presupuesto de cada certificado (después se convierte en factura en Xubio) y buscar la factura emitida.</p>
      <ul className="alertas">
        {CAMPOS_XUBIO.map(([k, n]) => <li key={k}>{n}: {actual[k]?.nombre ? <strong>{actual[k].nombre}</strong> : <span className="rojo">sin elegir</span>}</li>)}
      </ul>
      {!opciones ? (
        <div className="fila-botones"><button type="button" className="secundario" disabled={!!estado?.ocupado} onClick={traer}>Elegir desde Xubio</button></div>
      ) : (
        <>
          <div className="rejilla">
            {CAMPOS_XUBIO.map(([k, n, l]) => (
              <label key={k}>{n}
                <select value={elegidos[k]?.id ?? ''} onChange={elegir(k, l)}>
                  <option value="">—</option>
                  {opciones[l].map((o) => <option key={o.id} value={o.id}>{o.nombre}{o.cuit ? ` · ${o.cuit}` : ''}{o.codigo ? ` [${o.codigo}]` : ''}{o.iva != null ? ` · IVA ${o.iva} %` : ''}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="fila-botones">
            <button type="button" disabled={!!estado?.ocupado} onClick={guardar}>Guardar Xubio</button>
            <button type="button" className="terciario" onClick={() => { setOpciones(null); setElegidos(actual); }}>Cancelar</button>
          </div>
        </>
      )}
      {estado?.ocupado && <p className="aviso">{estado.ocupado}</p>}
      {estado?.error && <p className="aviso error">{estado.error}</p>}
      {estado?.ok && <p className="aviso ok">{estado.ok}</p>}
    </section>
  );
}

const TIPO_DE_CONCEPTO = { offshore: 'offshore', overlap: 'overlap', mob_demob: 'mob', standby: 'standby' };

/** Tarifario por día vigente a hoy: lo que paga el cliente y cómo se reparte (Company Man, Aequora, grossing up, TM). */
function Tarifario({ ctx }) {
  const par = parametrosVigentes(ctx.parametros, ctx.hoy);
  // Lo que cobra el Company Man a hoy: según la tarifa de cada persona activa de esa categoría.
  const cobraCM = (tipo, cat) => {
    const v = ctx.personal.filter((p) => p.activo !== false && p.categoria === cat).map((p) => tarifaCM(parametrosVigentes(ctx.parametros, ctx.hoy, p.id), tipo));
    return v.length ? v : [tarifaCM(par, tipo)];
  };
  const filas = CONCEPTOS.flatMap(([c, nc]) => CATEGORIAS.map(([cat, ncat]) => {
    const t = tarifaVigente(ctx.tarifas, c, cat, ctx.hoy);
    if (!t) return null;
    const cliente = t.tarifa == null ? null : Number(t.tarifa);
    if (!par) return { clave: `${c}|${cat}`, nc, ncat, cliente };
    const valores = cobraCM(TIPO_DE_CONCEPTO[c], cat);
    const neto = Math.max(...valores);
    const rango = Math.min(...valores) !== neto ? `${monto(Math.min(...valores))} a ${monto(neto)}` : null;
    const grossup = cat === 'extranjero' ? round2(neto * Number(par.grossup_extranjero)) : 0;
    const aequora = aequoraDia(par, TIPO_DE_CONCEPTO[c]);
    return { clave: `${c}|${cat}`, nc, ncat, cliente, neto, rango, grossup, margenAequora: round2(aequora - neto), aequora, tm: cliente == null ? null : round2(cliente - aequora - grossup) };
  })).filter(Boolean);

  return (
    <section>
      <h3>Tarifario por día (USD sin IVA, vigente al {fecha(ctx.hoy)})</h3>
      <div className="tabla-scroll">
        <table className="tabla">
          <thead>
            <tr>
              <th>Concepto</th><th>Categoría</th>
              <th className="num">Cobra al cliente</th>
              <th className="num">Cobra el Company Man</th>
              <th className="num">Aequora por día</th><th className="num">Margen Aequora</th>
              <th className="num">Grossing up (costo TM)</th><th className="num">Queda para TM</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.clave}>
                <td>{f.nc}</td><td>{f.ncat}</td>
                <td className="num fuerte">{f.cliente == null ? 'según ocurrencia' : monto(f.cliente)}</td>
                <td className="num">{f.rango ?? monto(f.neto)}</td>
                <td className="num">{monto(f.aequora)}</td><td className="num">{monto(f.margenAequora)}</td>
                <td className="num">{f.grossup ? monto(f.grossup) : '—'}</td>
                <td className="num fuerte">{monto(f.tm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ayuda">
        Se arma con las tablas de abajo. El Company Man cobra lo mismo sea local o extranjero; TM se lo paga directo por cuenta de Aequora y a Aequora le transfiere
        el margen (Aequora por día − Company Man). El grossing up de los extranjeros es un costo adicional de TM. Queda para TM = cliente − Aequora por día − grossing up
        (los reembolsables y su fee van aparte). Mob y Demob se pagan igual. Si los Company Man cobran distinto se muestra el rango y el resto se calcula con el mayor.
      </p>
    </section>
  );
}

/** Número con hasta 2 decimales, para mostrar en un input ("1520", "2154,75"). */
const aCampo = (v) => (v == null || v === '' ? '' : String(round2(Number(v))).replace('.', ','));

/** Celda numérica que guarda al salir (o con Enter) solo si el valor cambió. */
function CeldaNumero({ valor, guardar, placeholder, ancho = 100 }) {
  return (
    <input
      key={String(valor)} className="celda num" inputMode="decimal" style={{ width: ancho }} placeholder={placeholder}
      defaultValue={aCampo(valor)}
      onBlur={(e) => { if (e.target.value !== aCampo(valor)) guardar(aNumero(e.target.value)); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

async function ejecutar(promesa, recargar) {
  try {
    const r = await promesa;
    if (r.error) throw r.error;
    await recargar();
  } catch (e) {
    alert(`No se pudo guardar: ${mensajeError(e)}`);
  }
}

const COLS_CM = [['neto_dia', 'Offshore'], ['cm_overlap', 'Overlap'], ['cm_mob_demob', 'Mob / Demob']];

/** Personal del proyecto y lo que cobra cada uno por día (USD), en una sola tabla. */
function PersonalYTarifas({ ctx }) {
  const tarifa = (p) => (ctx.parametros ?? []).filter((x) => x.persona_id === p.id).sort((x, y) => x.vigente_desde.localeCompare(y.vigente_desde)).at(-1) ?? null;
  const valor = (f, k) => (f?.[k] != null ? Number(f[k]) : f?.neto_dia != null ? Number(f.neto_dia) : null);
  const recargarTodo = async () => { await ctx.recargar('personal'); await ctx.recargar('parametros'); };
  const persona = (p, cambio) => ejecutar(supabase.from('op_personal').update(cambio).eq('id', p.id), () => ctx.recargar('personal'));
  function guardarTarifa(p, k, v) {
    if (v == null && k === 'neto_dia') return;
    const f = tarifa(p);
    return ejecutar(
      f ? supabase.from('op_parametros_pago').update({ [k]: v }).eq('id', f.id)
        : supabase.from('op_parametros_pago').insert({ proyecto_id: ctx.proyecto.id, persona_id: p.id, vigente_desde: '2000-01-01', [k]: v }),
      () => ctx.recargar('parametros'),
    );
  }
  async function agregar() {
    const nombre = window.prompt('Nombre del Company Man:');
    if (!nombre?.trim()) return;
    await ejecutar(supabase.from('op_personal').insert({ proyecto_id: ctx.proyecto.id, nombre: nombre.trim(), categoria: 'local', orden: ctx.personal.length + 1, activo: true }), recargarTodo);
  }
  async function borrar(p) {
    if (!window.confirm(`¿Borrar a ${p.nombre}?`)) return;
    try {
      const r = await supabase.from('op_personal').delete().eq('id', p.id);
      if (r.error) throw r.error;
      await recargarTodo();
    } catch {
      alert('No se puede borrar: tiene días cargados. Destildá "Activo".');
    }
  }
  return (
    <section>
      <h3>Company Man</h3>
      <div className="tabla-scroll">
        <table className="tabla tarifas-cm">
          <thead>
            <tr>
              <th>Nombre</th><th>Categoría</th><th>CUIT o ID</th><th>Condición fiscal</th>
              {COLS_CM.map(([k, n]) => <th key={k} className="num">{n} USD</th>)}
              <th>Activo</th><th />
            </tr>
          </thead>
          <tbody>
            {ctx.personal.map((p) => {
              const f = tarifa(p);
              return (
                <tr key={p.id}>
                  <td><input key={p.nombre} className="celda" style={{ width: 200 }} defaultValue={p.nombre} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.nombre && persona(p, { nombre: e.target.value.trim() })} /></td>
                  <td><select value={p.categoria} onChange={(e) => persona(p, { categoria: e.target.value })}>{CATEGORIAS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></td>
                  <td><input key={p.identificacion} className="celda" style={{ width: 130 }} defaultValue={p.identificacion ?? ''} onBlur={(e) => e.target.value.trim() !== (p.identificacion ?? '') && persona(p, { identificacion: e.target.value.trim() })} /></td>
                  <td><select value={p.condicion_fiscal ?? ''} onChange={(e) => persona(p, { condicion_fiscal: e.target.value || null })}>{CONDICION.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></td>
                  {COLS_CM.map(([k]) => <td key={k} className="num"><CeldaNumero valor={valor(f, k)} guardar={(v) => guardarTarifa(p, k, v)} ancho={90} /></td>)}
                  <td><input type="checkbox" checked={p.activo !== false} onChange={(e) => persona(p, { activo: e.target.checked })} /></td>
                  <td><button type="button" className="chico terciario rojo" onClick={() => borrar(p)}>Borrar</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="fila-botones"><button type="button" className="secundario" onClick={agregar}>+ Company Man</button></div>
    </section>
  );
}

/** Lo que se le cobra al cliente por día (USD sin IVA): conceptos en filas, Local / Extranjero en columnas. */
function TarifasCliente({ ctx }) {
  const actual = (c, cat) => tarifaVigente(ctx.tarifas, c, cat, '9999-12-31');
  function guardar(c, nc, cat, ncat, v) {
    const t = actual(c, cat);
    return ejecutar(
      t ? supabase.from('op_tarifas').update({ tarifa: v }).eq('id', t.id)
        : supabase.from('op_tarifas').insert({ proyecto_id: ctx.proyecto.id, concepto: c, categoria: cat, etiqueta: `${nc} ${ncat}`, tarifa: v, vigente_desde: ctx.proyecto.fecha_inicio ?? ctx.hoy, orden: ctx.tarifas.length + 1, siempre_visible: c !== 'standby' }),
      () => ctx.recargar('tarifas'),
    );
  }
  return (
    <section>
      <h3>Tarifa al cliente (USD por día, sin IVA)</h3>
      <table className="tabla tarifas-cm">
        <thead><tr><th>Concepto</th>{CATEGORIAS.map(([cat, n]) => <th key={cat} className="num">{n}</th>)}</tr></thead>
        <tbody>
          {CONCEPTOS.map(([c, nc]) => (
            <tr key={c}>
              <td>{nc}</td>
              {CATEGORIAS.map(([cat, ncat]) => (
                <td key={cat} className="num">
                  <CeldaNumero valor={actual(c, cat)?.tarifa} placeholder={c === 'standby' ? 'según ocurrencia' : ''} guardar={(v) => guardar(c, nc, cat, ncat, v)} ancho={130} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Lo que cobra Aequora por día y el gross-up de los extranjeros. */
function AequoraGrossup({ ctx }) {
  const g = (ctx.parametros ?? []).filter((x) => !x.persona_id).sort((x, y) => x.vigente_desde.localeCompare(y.vigente_desde)).at(-1) ?? null;
  const guardar = (cambio) => ejecutar(
    g ? supabase.from('op_parametros_pago').update(cambio).eq('id', g.id)
      : supabase.from('op_parametros_pago').insert({ proyecto_id: ctx.proyecto.id, vigente_desde: '2000-01-01', ...cambio }),
    () => ctx.recargar('parametros'),
  );
  const cols = [['aequora_dia_offshore', 'Offshore'], ['aequora_dia_overlap', 'Overlap'], ['aequora_dia_mob_demob', 'Mob / Demob']];
  return (
    <section>
      <h3>Aequora (USD por día) y gross-up</h3>
      <table className="tabla tarifas-cm">
        <thead><tr>{cols.map(([k, n]) => <th key={k} className="num">{n}</th>)}<th className="num">Gross-up extranjero %</th></tr></thead>
        <tbody>
          <tr>
            {cols.map(([k]) => <td key={k} className="num"><CeldaNumero valor={g?.[k]} guardar={(v) => guardar({ [k]: v })} /></td>)}
            <td className="num"><CeldaNumero valor={g?.grossup_extranjero == null ? null : Number(g.grossup_extranjero) * 100} guardar={(v) => guardar({ grossup_extranjero: v == null ? 0 : v / 100 })} /></td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

export default function Configuracion({ ctx }) {
  return (
    <>
      <Tarifario ctx={ctx} />
      <DatosProyecto key={ctx.proyecto.updated_at} ctx={ctx} />
      <Firma ctx={ctx} />
      <LogoCliente ctx={ctx} />
      <Pedido ctx={ctx} />
      <Xubio ctx={ctx} />

      <PersonalYTarifas ctx={ctx} />
      <TarifasCliente ctx={ctx} />
      <AequoraGrossup ctx={ctx} />
    </>
  );
}
