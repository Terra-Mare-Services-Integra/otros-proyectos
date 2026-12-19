import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { fecha, monto, tc as fTc, mensajeError } from '../lib/formato.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';
import { certificar, reembolsablesDelPeriodo } from '../lib/calculo/certificacion.js';
import { menor, ultimoDiaDelMes } from '../lib/calculo/fechas.js';
import { anterioresA, periodoEnCurso, proximoNumero } from '../lib/proyecto.js';
import { cabeceraDelCertificado, itemsDelCertificado } from '../lib/documento.js';
import { abrir, borrarArchivo } from '../lib/archivos.js';
import { documento, generarExcel, generarPdf } from '../lib/generar.js';
import Seguimiento from './Seguimiento.jsx';

/** Calcular el próximo certificado (o rehacer el borrador) y guardarlo como borrador. */
function Certificar({ ctx, borrador, alAvisar }) {
  const cerrados = useMemo(() => ctx.certificados.filter((c) => c.id !== borrador?.id), [ctx.certificados, borrador?.id]);
  const desde = borrador ? borrador.desde : periodoEnCurso(ctx.proyecto, cerrados, ctx.movimientos, '9999-12-31')?.desde;
  const sugerido = desde ? (borrador?.hasta ?? (desde <= ctx.hoy ? menor(ultimoDiaDelMes(desde), ctx.hoy) : ultimoDiaDelMes(desde))) : '';
  const [hasta, setHasta] = useState(sugerido);
  const [guardando, setGuardando] = useState(false);
  // Comprobantes que se dejan para el certificado siguiente (siguen "sin certificar").
  const [fuera, setFuera] = useState(() => new Set());
  const numero = borrador?.numero ?? proximoNumero(ctx.certificados);

  const candidatos = useMemo(
    () => (desde && hasta && hasta >= desde ? reembolsablesDelPeriodo(ctx.reembolsables, desde, hasta, borrador?.id ?? null) : []),
    [ctx.reembolsables, desde, hasta, borrador?.id],
  );
  const calculo = useMemo(() => {
    if (!desde || !hasta || hasta < desde) return null;
    return certificar({
      movimientos: ctx.movimientos, personal: ctx.personal, tarifas: ctx.tarifas, reembolsables: ctx.reembolsables.filter((r) => !fuera.has(r.id)), feePct: ctx.proyecto.fee_pct,
      desde, hasta, anteriores: anterioresA(numero, cerrados, ctx.items), certificadoId: borrador?.id ?? null,
    });
  }, [desde, hasta, numero, borrador?.id, cerrados, ctx.movimientos, ctx.personal, ctx.tarifas, ctx.reembolsables, ctx.proyecto.fee_pct, ctx.items, fuera]);
  const alternar = (id) => setFuera((f) => { const n = new Set(f); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (!desde) return null;
  const sinArchivo = calculo?.reembolsables.filter((r) => !r.archivo_ruta) ?? [];
  const atrasados = calculo?.reembolsables.filter((r) => r.atrasado) ?? [];
  const cambio = borrador && calculo && Number(borrador.total) !== calculo.totales.total;

  async function guardar() {
    setGuardando(true);
    try {
      const { data, error } = await supabase.rpc('op_guardar_borrador', {
        p_proyecto: ctx.proyecto.id,
        p_cert: { ...cabeceraDelCertificado(calculo), id: borrador?.id ?? null },
        p_items: itemsDelCertificado(calculo, ctx.personal),
        p_reembolsables: calculo.reembolsables.map((r) => r.id),
      });
      if (error) throw error;
      if (!data) throw new Error('La base no devolvió el certificado guardado.');
      await ctx.recargar('certificados', 'reembolsables');
      alAvisar({ ok: true, texto: `Borrador del Cert. N.º ${numero} guardado: USD ${monto(calculo.totales.total)}.` });
    } catch (e) {
      alAvisar({ ok: false, texto: `No se pudo guardar el borrador: ${mensajeError(e)}` });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="formulario">
      <h3>{borrador ? `Borrador del Cert. N.º ${numero}` : `Próximo certificado: N.º ${numero}`}</h3>
      <div className="fila">
        <label>Desde<input type="date" value={desde} disabled /></label>
        <label>Hasta (cierre)<input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} disabled={guardando} /></label>
      </div>
      {hasta && hasta < desde && <p className="aviso error">La fecha de cierre tiene que ser igual o posterior al {fecha(desde)}.</p>}
      {calculo && (
        <>
          <div className="kpis">
            <div className="kpi"><span className="etiqueta">Tarifados</span><span className="kpi-valor">{monto(calculo.totales.tarifados)}</span><span className="ayuda">{calculo.lineas.reduce((s, l) => s + l.dias, 0)} días · {calculo.lineas.length} tramos</span></div>
            <div className="kpi"><span className="etiqueta">Reembolsables + fee</span><span className="kpi-valor">{monto(calculo.totales.reembolsablesConFee)}</span><span className="ayuda">{calculo.reembolsables.length} comprobantes · fee {monto(calculo.totales.fee)}</span></div>
            <div className="kpi fuerte"><span className="etiqueta">Total del certificado</span><span className="kpi-valor">USD {monto(calculo.totales.total)}</span><span className="ayuda">{fecha(desde)} al {fecha(hasta)}</span></div>
          </div>
          <div className="tabla-scroll">
            <table className="tabla">
              <thead><tr><th>Concepto</th><th className="num">Tarifa</th><th className="num">Anterior</th><th className="num">Actual</th><th className="num">Acumulado</th><th className="num">Importe actual</th></tr></thead>
              <tbody>
                {calculo.resumen.map((f) => (
                  <tr key={`${f.concepto}|${f.categoria}|${f.tarifa}`}>
                    <td>{f.etiqueta}</td><td className="num">{monto(f.tarifa)}</td><td className="num">{f.anterior}</td><td className="num">{f.actual}</td><td className="num">{f.acumulado}</td><td className="num">{monto(f.importeActual)}</td>
                  </tr>
                ))}
                <tr><td>Reembolsables (incluye fee)</td><td /><td className="num">{monto(calculo.filaReembolsables.anterior)}</td><td className="num">{monto(calculo.filaReembolsables.actual)}</td><td className="num">{monto(calculo.filaReembolsables.acumulado)}</td><td className="num">{monto(calculo.filaReembolsables.actual)}</td></tr>
              </tbody>
              <tfoot><tr><td colSpan={5}>Total</td><td className="num">{monto(calculo.totales.total)}</td></tr></tfoot>
            </table>
          </div>
          {candidatos.length > 0 && (
            <details className="bloque" open={fuera.size > 0}>
              <summary>Reembolsables de este certificado: {calculo.reembolsables.length} de {candidatos.length}{fuera.size > 0 && ` (${fuera.size} quedan para el siguiente)`}</summary>
              <div className="tabla-scroll">
                <table className="tabla">
                  <thead><tr><th>Entra</th><th>Fecha</th><th>Proveedor</th><th>Concepto</th><th className="num">Neto USD</th></tr></thead>
                  <tbody>
                    {candidatos.map((r) => (
                      <tr key={r.id} className={fuera.has(r.id) ? 'apagada' : ''}>
                        <td><input type="checkbox" checked={!fuera.has(r.id)} onChange={() => alternar(r.id)} disabled={guardando} aria-label={`Incluir ${r.proveedor} ${r.numero}`} /></td>
                        <td>{fecha(r.fecha)}{r.atrasado && <div className="ayuda">anterior al período</div>}</td>
                        <td>{r.proveedor}<div className="ayuda mono">{r.tipo_comprobante} {r.numero}</div></td>
                        <td>{r.concepto}</td>
                        <td className="num">{monto(r.importe_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ayuda">Entran todos los comprobantes sin certificar con fecha hasta el cierre. Destildá los que quieras dejar para el certificado siguiente.</p>
            </details>
          )}
          <ul className="alertas">
            {calculo.errores.map((e) => <li key={e} className="rojo">{e}</li>)}
            {hasta > ctx.hoy && <li>El cierre es posterior a hoy: se certifican días que todavía no pasaron.</li>}
            {sinArchivo.length > 0 && <li>{sinArchivo.length} comprobante(s) sin PDF cargado: no se van a adjuntar ({sinArchivo.map((r) => `${r.proveedor} ${r.numero}`).join(', ')}).</li>}
            {atrasados.map((r) => <li key={r.id}>{r.proveedor} {r.numero} ({fecha(r.fecha)}) es anterior al período: entra igual, marcado como atrasado.</li>)}
            {cambio && <li>Cambió desde que se guardó el borrador: guardado USD {monto(borrador.total)}, ahora USD {monto(calculo.totales.total)}. Rehacelo para actualizarlo.</li>}
          </ul>
          <div className="fila-botones">
            <button onClick={guardar} disabled={guardando || calculo.errores.length > 0 || (!calculo.lineas.length && !calculo.reembolsables.length)}>
              {guardando ? 'Guardando…' : borrador ? 'Rehacer borrador' : 'Guardar borrador'}
            </button>
            {calculo.errores.length > 0 && <span className="aviso error">Corregí los errores para poder guardar.</span>}
          </div>
        </>
      )}
    </section>
  );
}

export default function Certificados({ ctx }) {
  const certs = [...ctx.certificados].sort((a, b) => b.numero - a.numero);
  const borrador = certs.find((c) => c.estado === 'borrador') ?? null;
  const ultimo = certs[0]?.id;
  const [ocupado, setOcupado] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [seguir, setSeguir] = useState(null);
  const seguido = certs.find((c) => c.id === seguir && c.estado !== 'borrador');

  async function accion(clave, fn) {
    setOcupado(clave);
    setAviso(null);
    try {
      await fn();
    } catch (e) {
      setAviso({ ok: false, texto: mensajeError(e) });
    } finally {
      setOcupado(null);
    }
  }

  const bajar = (c, tipo) => accion(`${c.id}-${tipo}`, async () => {
    const avisos = tipo === 'excel' ? await generarExcel(ctx, c) : await generarPdf(ctx, c);
    if (ctx.editor) await ctx.recargar('certificados');
    setAviso({ ok: true, texto: `${tipo === 'excel' ? 'Excel' : 'PDF'} del Cert. N.º ${c.numero} generado.`, avisos });
  });

  const presentar = (c) => accion(`${c.id}-presentar`, async () => {
    const doc = documento(ctx, c);
    const porId = new Map(ctx.reembolsables.map((r) => [r.id, r]));
    const faltan = doc.reembolsables.filter((x) => !porId.get(x.reembolsable_id)?.archivo_ruta);
    const dudas = [
      !ctx.proyecto.firma_ruta && '• No hay firma del apoderado cargada (Configuración).',
      faltan.length > 0 && `• ${faltan.length} comprobante(s) sin PDF: no se adjuntan.`,
    ].filter(Boolean);
    const texto = `¿Presentar el Cert. N.º ${c.numero} (${fecha(c.desde)} al ${fecha(c.hasta)}) por USD ${monto(c.total)}?\n\n`
      + 'Se generan el Excel y el PDF definitivos y el certificado ya no se puede recalcular.'
      + (dudas.length ? `\n\nAtención:\n${dudas.join('\n')}` : '');
    if (!window.confirm(texto)) return;
    const avisos = [...await generarExcel(ctx, c, { bajar: false }), ...await generarPdf(ctx, c)];
    const r = await supabase.from('op_certificados').update({ estado: 'presentado', fecha_presentacion: ctx.hoy }).eq('id', c.id);
    if (r.error) throw r.error;
    await ctx.recargar('certificados', 'reembolsables');
    setAviso({ ok: true, texto: `Cert. N.º ${c.numero} presentado. El PDF se bajó a tu computadora para enviarlo.`, avisos: [...new Set(avisos)] });
  });

  const volver = (c) => accion(`${c.id}-volver`, async () => {
    if (!window.confirm(`¿Volver el Cert. N.º ${c.numero} a borrador? Se puede recalcular y hay que presentarlo de nuevo.`)) return;
    const r = await supabase.from('op_certificados').update({ estado: 'borrador', fecha_presentacion: null }).eq('id', c.id);
    if (r.error) throw r.error;
    await ctx.recargar('certificados', 'reembolsables');
    setAviso({ ok: true, texto: `Cert. N.º ${c.numero} volvió a borrador.` });
  });

  const borrar = (c) => accion(`${c.id}-borrar`, async () => {
    if (!window.confirm(`¿Borrar el borrador del Cert. N.º ${c.numero}? Sus días y comprobantes vuelven a quedar sin certificar.`)) return;
    const r = await supabase.from('op_certificados').delete().eq('id', c.id);
    if (r.error) throw r.error;
    await Promise.all([c.pdf_ruta, c.excel_ruta].filter(Boolean).map((ruta) => borrarArchivo(ruta).catch(() => {})));
    await ctx.recargar('certificados', 'reembolsables');
    setAviso({ ok: true, texto: `Borrador del Cert. N.º ${c.numero} borrado.` });
  });

  return (
    <section>
      {ctx.editor && <Certificar key={`${borrador?.id ?? 'nuevo'}-${borrador?.updated_at ?? ''}-${ctx.certificados.length}`} ctx={ctx} borrador={borrador} alAvisar={setAviso} />}
      {aviso && (
        <div className={`aviso ${aviso.ok ? 'ok' : 'error'}`}>
          {aviso.texto}
          {aviso.avisos?.length > 0 && <ul className="alertas">{aviso.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
        </div>
      )}
      {seguido && <Seguimiento key={seguido.id} ctx={ctx} certificado={seguido} alCerrar={() => setSeguir(null)} />}
      <h3>Certificados</h3>
      {!certs.length ? <div className="vacio">Todavía no hay certificados.</div> : (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>N.º</th><th>Período</th><th>Estado</th><th className="num">Total certificado</th><th>HES</th><th className="num">Total HES</th>
                <th>Factura</th><th className="num">TC factura</th><th>Vencimiento</th><th>Cobro</th><th>Archivos</th>
              </tr>
            </thead>
            <tbody>
              {certs.map((c) => (
                <tr key={c.id} className={c.id === seguir ? 'elegido' : undefined}>
                  <td className="fuerte">{c.numero}</td>
                  <td>{fecha(c.desde)} al {fecha(c.hasta)}{c.fecha_presentacion && <div className="ayuda">Presentado {fecha(c.fecha_presentacion)}</div>}</td>
                  <td><span className={`chip estado-${c.estado}`}>{ESTADO_NOMBRE[c.estado]}</span></td>
                  <td className="num">{monto(c.total)}</td>
                  <td className="mono">{c.hes_nro || '—'}</td>
                  <td className="num">{monto(c.hes_total)}{c.hes_total != null && Number(c.hes_total) !== Number(c.total) && <div className="ayuda rojo">dif. {monto(Number(c.hes_total) - Number(c.total))}</div>}</td>
                  <td className="mono">{c.factura_nro || '—'}{c.factura_fecha && <div className="ayuda">{fecha(c.factura_fecha)}</div>}</td>
                  <td className="num">{fTc(c.factura_tc)}{c.factura_tc_fecha && <div className="ayuda">BNA {fecha(c.factura_tc_fecha)}</div>}</td>
                  <td>{fecha(c.vencimiento)}</td>
                  <td>{c.cobro_fecha ? <span className="chip ok">Cobrado {fecha(c.cobro_fecha)}</span> : c.cobro_estimado ? <>Estimado {fecha(c.cobro_estimado)}</> : '—'}</td>
                  <td>
                    <div className="acciones">
                      {c.estado !== 'borrador' && <button className="chico" onClick={() => setSeguir(c.id === seguir ? null : c.id)}>Seguimiento</button>}
                      <button className="chico secundario" disabled={!!ocupado} onClick={() => bajar(c, 'excel')}>{ocupado === `${c.id}-excel` ? 'Generando…' : 'Excel'}</button>
                      <button className="chico secundario" disabled={!!ocupado} onClick={() => bajar(c, 'pdf')}>{ocupado === `${c.id}-pdf` ? 'Generando…' : 'PDF'}</button>
                      {c.pdf_ruta && c.estado !== 'borrador' && <button className="enlace" onClick={() => abrir(c.pdf_ruta)}>PDF presentado</button>}
                      {ctx.editor && c.estado === 'borrador' && <>
                        <button className="chico" disabled={!!ocupado} onClick={() => presentar(c)}>{ocupado === `${c.id}-presentar` ? 'Presentando…' : 'Presentar…'}</button>
                        <button className="chico terciario peligro" disabled={!!ocupado} onClick={() => borrar(c)}>Borrar</button>
                      </>}
                      {ctx.editor && c.estado === 'presentado' && c.id === ultimo && !borrador && <button className="chico terciario" disabled={!!ocupado} onClick={() => volver(c)}>Volver a borrador</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {certs.some((c) => c.notas) && <ul className="alertas">{certs.filter((c) => c.notas).map((c) => <li key={c.id}>Cert. N.º {c.numero}: {c.notas}</li>)}</ul>}
    </section>
  );
}
