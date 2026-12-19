import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, mensajeError, monto } from '../lib/formato.js';
import { tarifaVigente } from '../lib/calculo/certificacion.js';
import { aequoraDia, parametrosVigentes, tarifaCM } from '../lib/calculo/costos.js';
import { round2 } from '../lib/calculo/fechas.js';
import { rutaArchivo, subir, urlFirmada, borrarArchivo } from '../lib/archivos.js';
import TablaEditable from '../componentes/TablaEditable.jsx';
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

const COLS_CM = [['neto_dia', 'Offshore'], ['cm_overlap', 'Overlap'], ['cm_mob_demob', 'Mob / Demob'], ['cm_standby', 'Standby']];

/**
 * Lo que cobra cada Company Man por día, en USD: una fila por persona, una columna por concepto.
 * Edita la vigencia más reciente de cada persona (las anteriores quedan para los días ya trabajados).
 */
function TarifasCompanyMan({ ctx }) {
  const actual = (persona) => (ctx.parametros ?? []).filter((x) => x.persona_id === persona.id).sort((x, y) => x.vigente_desde.localeCompare(y.vigente_desde)).at(-1) ?? null;
  async function guardar(persona, k, texto) {
    const fila = actual(persona);
    const v = aNumero(texto);
    const anterior = fila?.[k] == null ? null : Number(fila[k]);
    if (v === anterior || (k === 'neto_dia' && v == null)) return;
    try {
      const r = fila
        ? await supabase.from('op_parametros_pago').update({ [k]: v }).eq('id', fila.id)
        : await supabase.from('op_parametros_pago').insert({ proyecto_id: ctx.proyecto.id, persona_id: persona.id, vigente_desde: ctx.proyecto.fecha_inicio ?? '2000-01-01', [k]: v });
      if (r.error) throw r.error;
      await ctx.recargar('parametros');
    } catch (e) {
      alert(`No se pudo guardar: ${mensajeError(e)}`);
    }
  }
  return (
    <section>
      <h3>Tarifa Company Man (USD por día, costo interno)</h3>
      <div className="tabla-scroll">
        <table className="tabla tarifas-cm">
          <thead><tr><th>Company Man</th>{COLS_CM.map(([k, n]) => <th key={k} className="num">{n}</th>)}<th>Rige desde</th></tr></thead>
          <tbody>
            {ctx.personal.map((p) => {
              const f = actual(p);
              const filas = (ctx.parametros ?? []).filter((x) => x.persona_id === p.id).sort((x, y) => x.vigente_desde.localeCompare(y.vigente_desde));
              const anterior = filas.length > 1 ? filas.at(-2) : null;
              // Valor que regía antes de la vigencia actual, si era distinto (los días anteriores se pagan a ese).
              const antes = (k) => {
                if (!anterior) return null;
                const v = (x) => (x[k] == null ? Number(x.neto_dia) : Number(x[k]));
                return v(anterior) !== v(f) ? v(anterior) : null;
              };
              return (
                <tr key={p.id}>
                  <td>{p.nombre}<div className="ayuda">{p.categoria === 'extranjero' ? 'Extranjero' : 'Local'}</div></td>
                  {COLS_CM.map(([k]) => (
                    <td key={k} className="num">
                      <input
                        key={`${f?.id}-${f?.[k]}`} className="celda num" inputMode="decimal" defaultValue={f?.[k] == null ? '' : String(Number(f[k])).replace('.', ',')}
                        placeholder={k === 'neto_dia' ? '' : '= Offshore'} onBlur={(e) => guardar(p, k, e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      />
                      {antes(k) != null && <div className="ayuda">antes: {monto(antes(k))}</div>}
                    </td>
                  ))}
                  <td className="ayuda">{f ? fecha(f.vigente_desde) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="ayuda">Igual para local o extranjero. Vacío = se paga como el Offshore. Se guarda al salir de la celda. Cada valor rige desde la fecha de la última columna; los días anteriores se pagan al valor de antes. Los Company Man nuevos aparecen solos al darlos de alta en Personal.</p>
    </section>
  );
}

export default function Configuracion({ ctx }) {
  const pid = ctx.proyecto.id;
  const hoyIso = ctx.hoy;
  return (
    <>
      <Tarifario ctx={ctx} />
      <DatosProyecto key={ctx.proyecto.updated_at} ctx={ctx} />
      <Firma ctx={ctx} />
      <LogoCliente ctx={ctx} />
      <Pedido ctx={ctx} />
      <Xubio ctx={ctx} />

      <section>
        <h3>Personal</h3>
        <TablaEditable
          tabla="op_personal" filas={ctx.personal} alGuardar={() => ctx.recargar('personal')} textoNueva="+ Persona" borrable
          nueva={{ proyecto_id: pid, orden: ctx.personal.length + 1, activo: true }}
          columnas={[
            { k: 'nombre', nombre: 'Nombre', tipo: 'texto', requerido: true, ancho: 220 },
            { k: 'categoria', nombre: 'Categoría', tipo: 'select', opciones: CATEGORIAS, requerido: true },
            { k: 'identificacion', nombre: 'CUIT o ID', tipo: 'texto', ancho: 140 },
            { k: 'condicion_fiscal', nombre: 'Condición fiscal', tipo: 'select', opciones: CONDICION },
            { k: 'orden', nombre: 'Orden', tipo: 'numero', ancho: 50 },
            { k: 'activo', nombre: 'Activo', tipo: 'bool' },
          ]}
        />
        <p className="ayuda">Una persona con movimientos no se puede borrar: desactivala.</p>
      </section>

      <section>
        <h3>Tarifas al cliente (USD/día sin IVA)</h3>
        <TablaEditable
          tabla="op_tarifas" filas={ctx.tarifas} alGuardar={() => ctx.recargar('tarifas')} textoNueva="+ Tarifa o nueva vigencia" borrable
          nueva={{ proyecto_id: pid, orden: ctx.tarifas.length + 1, unidad: 'DIA', siempre_visible: true, vigente_desde: hoyIso }}
          columnas={[
            { k: 'etiqueta', nombre: 'Concepto en el certificado', tipo: 'texto', requerido: true, ancho: 240 },
            { k: 'concepto', nombre: 'Tipo', tipo: 'select', opciones: CONCEPTOS, requerido: true },
            { k: 'categoria', nombre: 'Categoría', tipo: 'select', opciones: CATEGORIAS, requerido: true },
            { k: 'detalle', nombre: 'Nombre en el Anexo', tipo: 'texto', ancho: 220 },
            { k: 'tarifa', nombre: 'Tarifa', tipo: 'numero', placeholder: 'según ocurrencia' },
            { k: 'vigente_desde', nombre: 'Vigente desde', tipo: 'fecha', requerido: true },
            { k: 'orden', nombre: 'Orden', tipo: 'numero', ancho: 50 },
            { k: 'siempre_visible', nombre: 'Siempre en el certificado', tipo: 'bool' },
          ]}
        />
        <p className="ayuda">Para cambiar una tarifa desde una fecha, agregá una fila con el mismo tipo y categoría y la nueva "vigente desde": los días anteriores siguen con la tarifa vieja. Tarifa vacía = según ocurrencia (se carga en cada movimiento de standby).</p>
      </section>

      <TarifasCompanyMan ctx={ctx} />

      <section>
        <h3>Aequora y gross-up</h3>
        <TablaEditable
          tabla="op_parametros_pago" filas={(ctx.parametros ?? []).filter((x) => !x.persona_id)} alGuardar={() => ctx.recargar('parametros')} textoNueva="+ Nueva vigencia"
          nueva={{ proyecto_id: pid, vigente_desde: hoyIso }}
          columnas={[
            { k: 'vigente_desde', nombre: 'Vigente desde', tipo: 'fecha', requerido: true },
            { k: 'aequora_dia_offshore', nombre: 'Aequora Offshore', tipo: 'numero' },
            { k: 'aequora_dia_overlap', nombre: 'Aequora Overlap', tipo: 'numero' },
            { k: 'aequora_dia_mob_demob', nombre: 'Aequora Mob/Demob', tipo: 'numero' },
            { k: 'aequora_dia_standby', nombre: 'Aequora Standby', tipo: 'numero' },
            { k: 'grossup_extranjero', nombre: 'Gross-up extranjero', tipo: 'numero', placeholder: '0,417599' },
            { k: 'notas', nombre: 'Notas', tipo: 'texto', ancho: 220 },
          ]}
        />
        <p className="ayuda">Aequora = lo que cobra Aequora por día en total: TM le paga al Company Man y a Aequora la diferencia. El gross-up va como fracción (0,417599 = 41,7599 %) y es un costo adicional de TM por los extranjeros.</p>
      </section>
    </>
  );
}
