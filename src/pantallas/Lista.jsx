import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { fecha, mensajeError, monto } from '../lib/formato.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';

const ESTADO_PROYECTO = { activo: 'Activo', pausado: 'Pausado', cerrado: 'Cerrado' };

/** Lo que falta hacer en un proyecto, a partir de sus certificados y comprobantes. */
function pendientes(certs, sinCertificar) {
  const p = [];
  for (const c of certs) {
    if (c.estado === 'borrador') p.push(`Cert. ${c.numero}: borrador sin presentar`);
    if (c.estado === 'presentado') p.push(`Cert. ${c.numero}: esperando HES`);
    if (c.estado === 'hes_recibida') p.push(`Cert. ${c.numero}: falta facturar`);
    if (c.estado === 'facturado') p.push(`Cert. ${c.numero}: cobro estimado ${fecha(c.cobro_estimado)}`);
  }
  if (sinCertificar) p.push(`${sinCertificar} comprobante${sinCertificar === 1 ? '' : 's'} sin certificar`);
  return p;
}

export default function Lista({ editor }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [nuevo, setNuevo] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [p, c, r] = await Promise.all([
        supabase.from('op_proyectos').select('*').order('nombre'),
        supabase.from('op_certificados').select('id, proyecto_id, numero, estado, total, hes_total, cobro_estimado, hasta').order('numero'),
        supabase.from('op_reembolsables').select('id, proyecto_id, certificado_id'),
      ]);
      const err = [p, c, r].find((x) => x.error);
      if (err) throw err.error;
      setDatos({ proyectos: p.data ?? [], certificados: c.data ?? [], reembolsables: r.data ?? [] });
    } catch (e) {
      setError(mensajeError(e));
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function crear(e) {
    e.preventDefault();
    setGuardando(true);
    try {
      const { data, error: err } = await supabase.from('op_proyectos')
        .insert({ nombre: nuevo.nombre.trim(), cliente: nuevo.cliente.trim(), fecha_inicio: nuevo.fecha_inicio || null })
        .select('id').maybeSingle();
      if (err) throw err;
      if (data?.id) window.location.hash = `#/p/${data.id}/config`;
    } catch (e2) {
      alert(`No se pudo crear el proyecto: ${mensajeError(e2)}`);
    } finally {
      setGuardando(false);
    }
  }

  if (error) return <p className="aviso error">No se pudieron leer los proyectos: {error}</p>;
  if (!datos) return <p className="aviso">Cargando…</p>;

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Otros Proyectos.</h1>
          <div className="filete" />
          <p className="aviso">Proyectos puntuales de Terra Mare: personal por día, reembolsables y certificación mensual al cliente.</p>
        </div>
        {editor && !nuevo && <button onClick={() => setNuevo({ nombre: '', cliente: '', fecha_inicio: '' })}>+ Proyecto</button>}
      </div>

      {nuevo && (
        <form className="formulario" onSubmit={crear}>
          <h3>Nuevo proyecto</h3>
          <div className="fila">
            <label>Nombre<input required value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} /></label>
            <label>Cliente<input value={nuevo.cliente} onChange={(e) => setNuevo({ ...nuevo, cliente: e.target.value })} /></label>
            <label>Inicio<input type="date" value={nuevo.fecha_inicio} onChange={(e) => setNuevo({ ...nuevo, fecha_inicio: e.target.value })} /></label>
          </div>
          <p className="ayuda">Después se completan contrato, tarifas, personal y parámetros en Configuración.</p>
          <div className="fila-botones">
            <button disabled={guardando}>{guardando ? 'Creando…' : 'Crear'}</button>
            <button type="button" className="secundario" onClick={() => setNuevo(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {!datos.proyectos.length ? <div className="vacio">Todavía no hay proyectos.</div> : (
        <div className="proyectos">
          {datos.proyectos.map((p) => {
            const certs = datos.certificados.filter((c) => c.proyecto_id === p.id);
            const ultimo = certs.at(-1);
            const sinCert = datos.reembolsables.filter((r) => r.proyecto_id === p.id && !r.certificado_id).length;
            const pend = pendientes(certs, sinCert);
            return (
              <a key={p.id} className={`tarjeta-proyecto ${p.estado}`} href={`#/p/${p.id}/resumen`}>
                <div className="fila-sup">
                  <span className="overline">{p.cliente || 'Sin cliente'}</span>
                  <span className={`chip ${p.estado === 'activo' ? 'ok' : ''}`}>{ESTADO_PROYECTO[p.estado] ?? p.estado}</span>
                </div>
                <h2>{p.nombre}</h2>
                <div className="ayuda">
                  {p.contrato_nro && <>Contrato {p.contrato_nro} · </>}{p.pedido_nro && <>Pedido {p.pedido_nro} · </>}desde {fecha(p.fecha_inicio)}
                </div>
                <div className="ultimo">
                  {ultimo
                    ? <>Último: <strong>Cert. N.º {ultimo.numero}</strong> al {fecha(ultimo.hasta)} · {ESTADO_NOMBRE[ultimo.estado]} · USD {monto(ultimo.hes_total ?? ultimo.total)}</>
                    : 'Sin certificados todavía.'}
                </div>
                {pend.length > 0 && <ul className="pendientes">{pend.map((x) => <li key={x}>{x}</li>)}</ul>}
              </a>
            );
          })}
        </div>
      )}
    </>
  );
}
