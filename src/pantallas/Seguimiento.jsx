import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { aNumero, fecha, monto, tc as fTc, mensajeError } from '../lib/formato.js';
import { tcFactura } from '../lib/calculo/tc.js';
import {
  ESTADO_NOMBRE, alertasSeguimiento, controlHes, datosFactura, estadoSegun, fechaDeCobro, mailFactura,
} from '../lib/calculo/seguimiento.js';
import { abrir, rutaArchivo, sello, subir } from '../lib/archivos.js';
import { buscarFacturaXubio, enviarPresupuestoXubio } from '../lib/xubio.js';

const texto = (v) => (v == null ? '' : String(v));
const numeroTexto = (v) => (v == null ? '' : String(v).replace('.', ','));

async function copiar(t) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    window.prompt('Copiá el texto:', t);
  }
}

function Copiable({ etiqueta, valor, largo }) {
  return (
    <div className="copiable">
      <span className="etiqueta">{etiqueta}</span>
      {largo ? <pre>{valor}</pre> : <span className="valor">{valor || '—'}</span>}
      {valor ? <button type="button" className="chico terciario" onClick={() => copiar(valor)}>Copiar</button> : <span />}
    </div>
  );
}

/** Seguimiento de un certificado ya presentado: HES, factura, envío y cobro. */
export default function Seguimiento({ ctx, certificado: c, alCerrar }) {
  const d = ctx.proyecto.datos ?? {};
  const inicial = () => ({
    hes_nro: texto(c.hes_nro), hes_total: numeroTexto(c.hes_total), hes_fecha: texto(c.hes_fecha),
    factura_nro: texto(c.factura_nro), factura_fecha: texto(c.factura_fecha), factura_tc: numeroTexto(c.factura_tc),
    mail_enviado: texto(c.mail_enviado), factura_recepcion: texto(c.factura_recepcion),
    cobro_fecha: texto(c.cobro_fecha), iva_cobro: texto(c.iva_cobro), notas: texto(c.notas),
  });
  const [f, setF] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [xubio, setXubio] = useState(null); // { ocupado, candidatas }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const editor = ctx.editor;

  // TC sugerido: BNA divisa vendedor del día hábil anterior a la emisión.
  const tcSugerido = f.factura_fecha ? tcFactura(ctx.serie, f.factura_fecha) : null;
  const tcManual = aNumero(f.factura_tc);
  const esManual = tcManual != null && tcManual !== Number(tcSugerido?.valor);
  const tcUsado = tcManual ?? tcSugerido?.valor ?? null;
  const tcFechaUsada = esManual ? null : tcSugerido?.fecha ?? null;
  const vista = { ...c, hes_nro: f.hes_nro, hes_total: aNumero(f.hes_total), factura_nro: f.factura_nro, factura_fecha: f.factura_fecha || null };
  const factura = datosFactura({ proyecto: ctx.proyecto, certificado: vista, tc: tcUsado ? { valor: tcUsado, fecha: tcFechaUsada } : null });
  const mail = mailFactura({ proyecto: ctx.proyecto, certificado: vista });
  const recepcion = f.factura_recepcion || f.mail_enviado;
  const cobro = recepcion ? fechaDeCobro(recepcion, Number(d.plazo_pago_dias ?? 30), d.dias_pago ?? [1, 4]) : null;
  const alertas = alertasSeguimiento({ ...c, ...vista, mail_enviado: f.mail_enviado || null, factura_recepcion: recepcion || null, cobro_estimado: cobro?.cobro ?? c.cobro_estimado, cobro_fecha: f.cobro_fecha || null, iva_cobro: f.iva_cobro || null }, ctx.hoy);
  const hesControl = controlHes(c.total, aNumero(f.hes_total));

  async function guardar(e) {
    e?.preventDefault();
    setGuardando(true);
    setAviso(null);
    try {
      const hesTotal = aNumero(f.hes_total);
      if (f.hes_total.trim() && hesTotal == null) throw new Error('El total de la HES no es un número.');
      if (f.factura_tc.trim() && tcManual == null) throw new Error('El TC de la factura no es un número.');
      const cambios = {
        hes_nro: f.hes_nro.trim(), hes_total: hesTotal, hes_fecha: f.hes_fecha || null,
        factura_nro: f.factura_nro.trim(), factura_fecha: f.factura_fecha || null,
        factura_tc: tcUsado, factura_tc_fecha: tcUsado == null ? null : tcFechaUsada,
        mail_enviado: f.mail_enviado || null, factura_recepcion: recepcion || null,
        vencimiento: cobro?.vencimiento ?? null, cobro_estimado: cobro?.cobro ?? null,
        cobro_fecha: f.cobro_fecha || null, iva_cobro: f.iva_cobro || null, notas: f.notas.trim(),
      };
      if (cambios.cobro_fecha && !cambios.factura_nro) throw new Error('Para registrar el cobro primero cargá la factura.');
      cambios.estado = estadoSegun({ ...c, ...cambios });
      const r = await supabase.from('op_certificados').update(cambios).eq('id', c.id);
      if (r.error) throw r.error;
      await ctx.recargar('certificados');
      setAviso({ ok: true, texto: `Guardado. Estado: ${ESTADO_NOMBRE[cambios.estado]}.` });
    } catch (err) {
      setAviso({ ok: false, texto: mensajeError(err) });
    } finally {
      setGuardando(false);
    }
  }

  async function subirPdf(campo, carpeta, e) {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;
    setGuardando(true);
    try {
      const ruta = await subir(rutaArchivo(ctx.proyecto.id, `certificados/${c.numero}/${carpeta}`, sello(), archivo.name), archivo);
      const r = await supabase.from('op_certificados').update({ [campo]: ruta }).eq('id', c.id);
      if (r.error) throw r.error;
      await ctx.recargar('certificados');
    } catch (err) {
      setAviso({ ok: false, texto: `No se pudo subir el PDF: ${mensajeError(err)}` });
    } finally {
      setGuardando(false);
    }
  }

  async function presupuesto() {
    if (!f.factura_fecha) { setAviso({ ok: false, texto: 'Cargá la fecha de emisión de la factura: el presupuesto usa el TC del día hábil anterior.' }); return; }
    if (!tcUsado) { setAviso({ ok: false, texto: 'No hay TC del día hábil anterior a la emisión: importalo en Tipo de cambio o cargalo a mano.' }); return; }
    const hesGuardada = c.hes_total == null ? null : Number(c.hes_total);
    if (aNumero(f.hes_total) !== hesGuardada) { setAviso({ ok: false, texto: 'Guardá el seguimiento antes: el presupuesto toma el total de la HES guardado.' }); return; }
    setXubio({ ocupado: 'presupuesto' });
    try {
      const r = await enviarPresupuestoXubio({ certificadoId: c.id, fechaEmision: f.factura_fecha, tc: tcUsado, item: factura.item, observaciones: factura.observaciones });
      await ctx.recargar('certificados');
      // Xubio puede informar el total en dólares o en pesos: se compara con los dos.
      const t = r.total != null ? Number(r.total) : null;
      const coincide = t == null || Math.abs(t - factura.total) <= 0.05 || Math.abs(t - factura.total * tcUsado) <= 1;
      setAviso({
        ok: coincide,
        texto: `Presupuesto ${r.numero || r.transaccion_id} ${r.actualizado ? 'actualizado' : 'creado'} en Xubio${t != null ? ` por ${monto(t)}` : ''}.`
          + (coincide ? ' Convertilo en factura en Xubio.' : ` Revisalo antes de facturar: la app da USD ${monto(factura.total)} (ARS ${monto(factura.total * tcUsado)}) con IVA.`),
      });
    } catch (err) {
      setAviso({ ok: false, texto: `Xubio: ${mensajeError(err)}` });
    } finally {
      setXubio(null);
    }
  }

  async function buscarFactura() {
    setXubio({ ocupado: 'buscar' });
    try {
      const r = await buscarFacturaXubio({ certificadoId: c.id, total: factura.total });
      setXubio({ candidatas: r.candidatas, revisadas: r.revisadas });
    } catch (err) {
      setXubio(null);
      setAviso({ ok: false, texto: `Xubio: ${mensajeError(err)}` });
    }
  }

  const pdf = (ruta, campo, carpeta, nombre) => (
    <div className="fila">
      {ruta ? <button type="button" className="enlace" onClick={() => abrir(ruta)}>Ver {nombre}</button> : <span className="ayuda">Sin PDF de {nombre}.</span>}
      {editor && <label className="subir"><span className="boton-chico">{ruta ? 'Cambiar' : 'Subir'} PDF</span><input type="file" accept="application/pdf,image/*" hidden disabled={guardando} onChange={(e) => subirPdf(campo, carpeta, e)} /></label>}
    </div>
  );

  return (
    <section className="seguimiento">
      <div className="fila-sup">
        <h3>Seguimiento del Cert. N.º {c.numero} · {fecha(c.desde)} al {fecha(c.hasta)} · USD {monto(c.total)}</h3>
        <button type="button" className="chico terciario" onClick={alCerrar}>Cerrar</button>
      </div>
      {alertas.length > 0 && <ul className="alertas">{alertas.map((a) => <li key={a}>{a}</li>)}</ul>}

      <form className="formulario" onSubmit={guardar}>
        <fieldset disabled={!editor || guardando}>
          <div className="pasos">
            <div>
              <h4>1. HES</h4>
              <label>N.º de HES<input value={f.hes_nro} onChange={set('hes_nro')} /></label>
              <label>Total de la HES (USD)<input inputMode="decimal" value={f.hes_total} onChange={set('hes_total')} /></label>
              {hesControl.diferencia != null && <span className={`ayuda ${hesControl.avisar ? 'rojo' : ''}`}>Diferencia con el certificado: {monto(hesControl.diferencia)}</span>}
              <label>Fecha de la HES<input type="date" value={f.hes_fecha} onChange={set('hes_fecha')} /></label>
              {pdf(c.hes_ruta, 'hes_ruta', 'hes', 'la HES')}
            </div>
            <div>
              <h4>2. Factura</h4>
              <label>Fecha de emisión<input type="date" value={f.factura_fecha} onChange={set('factura_fecha')} /></label>
              <label>TC BNA divisa vendedor
                <input inputMode="decimal" value={f.factura_tc} onChange={set('factura_tc')} placeholder={tcSugerido ? numeroTexto(tcSugerido.valor) : 'sin dato'} />
              </label>
              <span className="ayuda">{tcSugerido ? `Sugerido: ${fTc(tcSugerido.valor)} del ${fecha(tcSugerido.fecha)} (día hábil anterior).` : f.factura_fecha ? 'No hay TC anterior a esa fecha en la serie.' : 'Se completa con la fecha de emisión.'}</span>
              <label>N.º de factura<input value={f.factura_nro} onChange={set('factura_nro')} placeholder="A 00003-00000027" /></label>
              {pdf(c.factura_ruta, 'factura_ruta', 'factura', 'la factura')}
            </div>
            <div>
              <h4>3. Envío y vencimiento</h4>
              <label>Enviada por mail el<input type="date" value={f.mail_enviado} onChange={set('mail_enviado')} /></label>
              <label>Recibida por el cliente el<input type="date" value={f.factura_recepcion} onChange={set('factura_recepcion')} placeholder="igual al envío" /></label>
              <span className="ayuda">{cobro ? <>Vence el {fecha(cobro.vencimiento)} · cobro estimado <strong>{fecha(cobro.cobro)}</strong> (día de pago del cliente).</> : `Vencimiento = recepción + ${d.plazo_pago_dias ?? 30} días, corrido al siguiente día de pago.`}</span>
            </div>
            <div>
              <h4>4. Cobro</h4>
              <label>Cobrado el<input type="date" value={f.cobro_fecha} onChange={set('cobro_fecha')} /></label>
              <label>IVA cobrado en
                <select value={f.iva_cobro} onChange={set('iva_cobro')}>
                  <option value="">Sin dato</option><option value="efectivo">Efectivo</option><option value="certiva">CERTIVA</option>
                </select>
              </label>
              <label>Notas<textarea rows={3} value={f.notas} onChange={set('notas')} /></label>
            </div>
          </div>
        </fieldset>
        {aviso && <p className={`aviso ${aviso.ok ? 'ok' : 'error'}`}>{aviso.texto}</p>}
        {editor && <div className="fila-botones"><button disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar seguimiento'}</button></div>}
      </form>

      <div className="pasos">
        <div className="bloque-datos">
          <h4>Datos para facturar</h4>
          <Copiable etiqueta="Comprobante" valor={`${factura.tipo} a ${factura.cliente}${factura.clienteCuit ? ` (CUIT ${factura.clienteCuit})` : ''}`} />
          <Copiable etiqueta="Moneda" valor={`USD · ¿cancela en misma moneda? ${factura.cancelaMismaMoneda}`} />
          <Copiable etiqueta="TC" valor={factura.tc ? `${fTc(factura.tc)}${factura.tcFecha ? ` (BNA divisa vendedor del ${fecha(factura.tcFecha)})` : ''}` : ''} />
          <Copiable etiqueta="Período del servicio" valor={`${fecha(factura.desde)} al ${fecha(factura.hasta)}`} />
          <Copiable etiqueta="Ítem" valor={factura.item} />
          <Copiable etiqueta="Neto" valor={`USD ${monto(factura.neto)}${factura.hes.avisar ? ' (total de la HES)' : ''}`} />
          <Copiable etiqueta="IVA 21 %" valor={`USD ${monto(factura.iva)}`} />
          <Copiable etiqueta="Total" valor={`USD ${monto(factura.total)}${factura.ars ? ` · ARS ${monto(factura.ars.total)}` : ''}`} />
          <Copiable etiqueta="Observaciones" valor={factura.observaciones} largo />
          {!d.clausula_factura && <p className="aviso rojo">Falta la cláusula del contrato para las observaciones (Configuración).</p>}
          {editor && (
            <div className="fila-botones">
              <button type="button" className="secundario" disabled={!!xubio?.ocupado} onClick={presupuesto}>
                {xubio?.ocupado === 'presupuesto' ? 'Enviando…' : c.xubio?.transaccion_id ? 'Actualizar presupuesto en Xubio' : 'Crear presupuesto en Xubio'}
              </button>
              <button type="button" className="secundario" disabled={!!xubio?.ocupado} onClick={buscarFactura}>{xubio?.ocupado === 'buscar' ? 'Buscando…' : 'Buscar la factura en Xubio'}</button>
            </div>
          )}
          {c.xubio?.transaccion_id && <p className="ayuda">Presupuesto Xubio {c.xubio.numero || c.xubio.transaccion_id}{c.xubio.total != null ? ` · ${monto(c.xubio.total)}` : ''} · {fecha(String(c.xubio.enviado_at ?? '').slice(0, 10))}</p>}
          {xubio?.candidatas && (
            <div>
              <p className="ayuda">{xubio.candidatas.length ? 'Facturas encontradas (primero las que coinciden con el total):' : `No hay facturas al cliente desde el inicio del período (${xubio.revisadas} revisadas).`}</p>
              <ul className="alertas">
                {xubio.candidatas.slice(0, 8).map((x) => (
                  <li key={x.transaccionId ?? x.numero}>
                    {x.numero} · {fecha(x.fecha)} · {monto(x.total)} {x.coincide && <strong>coincide</strong>}{' '}
                    <button type="button" className="enlace" onClick={() => { setF({ ...f, factura_nro: x.numero, factura_fecha: x.fecha }); setXubio(null); }}>Usar</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="bloque-datos">
          <h4>Mail de envío</h4>
          <Copiable etiqueta="Para" valor={mail.para} />
          <Copiable etiqueta="Asunto" valor={mail.asunto} />
          <Copiable etiqueta="Texto" valor={mail.cuerpo} largo />
          <div className="fila-botones">
            <a className="boton-chico" href={`mailto:${encodeURIComponent(mail.para)}?subject=${encodeURIComponent(mail.asunto)}&body=${encodeURIComponent(mail.cuerpo)}`}>Abrir en el correo</a>
          </div>
          <p className="ayuda">Adjuntar (una factura por mail, dentro de las 48 h de emitida):</p>
          <ul className="alertas">
            <li>Factura: {c.factura_ruta ? <button type="button" className="enlace" onClick={() => abrir(c.factura_ruta)}>bajar</button> : 'falta el PDF'}</li>
            <li>Pedido: {d.pedido_ruta ? <button type="button" className="enlace" onClick={() => abrir(d.pedido_ruta)}>bajar</button> : 'falta el PDF (Configuración)'}</li>
            <li>HES: {c.hes_ruta ? <button type="button" className="enlace" onClick={() => abrir(c.hes_ruta)}>bajar</button> : 'falta el PDF'}</li>
          </ul>
          {!f.factura_nro && <p className="aviso">El asunto se completa con el número de factura.</p>}
        </div>
      </div>
    </section>
  );
}
