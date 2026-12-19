import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { fecha, hoy, mensajeError } from '../lib/formato.js';
import { desdeSerie } from '../lib/proyecto.js';
import Resumen from './Resumen.jsx';
import Calendario from './Calendario.jsx';
import Movimientos from './Movimientos.jsx';
import TipoCambio from './TipoCambio.jsx';
import Certificados from './Certificados.jsx';
import Configuracion from './Configuracion.jsx';
import Gastos from './Gastos.jsx';
import Distribucion from './Distribucion.jsx';
import Cashflow from './Cashflow.jsx';
import FacturacionPersonal from './FacturacionPersonal.jsx';
import CertificacionAequora from './CertificacionAequora.jsx';

const PESTANAS = [
  ['resumen', 'Resumen'],
  ['calendario', 'Calendario'],
  ['gastos', 'Gastos'],
  ['facturacion', 'Facturación del personal'],
  ['distribucion', 'Distribución de ingresos'],
  ['cashflow', 'Cashflow'],
  ['tc', 'Tipo de cambio'],
  ['certificados', 'Certificaciones VMOS'],
  ['aequora', 'Certificaciones Aequoramarine'],
  ['config', 'Configuración'],
];

const lectores = (id, proyecto, editor) => ({
  tarifas: () => supabase.from('op_tarifas').select('*').eq('proyecto_id', id).order('orden'),
  personal: () => supabase.from('op_personal').select('*').eq('proyecto_id', id).order('orden'),
  movimientos: () => supabase.from('op_movimientos').select('*').eq('proyecto_id', id).order('desde'),
  reembolsables: () => supabase.from('op_reembolsables').select('*').eq('proyecto_id', id).order('fecha'),
  certificados: () => supabase.from('op_certificados').select('*').eq('proyecto_id', id).order('numero'),
  parametros: () => (editor ? supabase.from('op_parametros_pago').select('*').eq('proyecto_id', id).order('vigente_desde') : Promise.resolve({ data: null, error: null })),
  costos: () => (editor ? supabase.from('op_costos').select('*').eq('proyecto_id', id).order('fecha') : Promise.resolve({ data: [], error: null })),
  pagos: () => (editor ? supabase.from('op_pagos').select('*').eq('proyecto_id', id) : Promise.resolve({ data: [], error: null })),
  serie: () => supabase.from('serie_usd').select('fecha, valor').gte('fecha', desdeSerie(proyecto)).order('fecha'),
});

export default function Proyecto({ id, pestana, editor }) {
  const [proyecto, setProyecto] = useState(undefined);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);

  const recargar = useCallback(async (...cuales) => {
    try {
      let p = proyecto;
      if (!p || cuales.includes('proyecto') || !cuales.length) {
        const r = await supabase.from('op_proyectos').select('*').eq('id', id).maybeSingle();
        if (r.error) throw r.error;
        p = r.data;
        setProyecto(p ?? null);
        if (!p) return;
      }
      const fuentes = lectores(id, p, editor);
      const nombres = (cuales.length ? cuales : Object.keys(fuentes)).filter((n) => fuentes[n]);
      const res = await Promise.all(nombres.map((n) => fuentes[n]()));
      const err = res.find((r) => r.error);
      if (err) throw err.error;
      const nuevos = Object.fromEntries(nombres.map((n, i) => [n, res[i].data ?? (n === 'parametros' ? null : [])]));
      // Los ítems (snapshot) dependen de los certificados.
      const certs = nuevos.certificados;
      if (certs) {
        const ids = certs.map((c) => c.id);
        const it = ids.length ? await supabase.from('op_certificado_items').select('*').in('certificado_id', ids).order('orden') : { data: [], error: null };
        if (it.error) throw it.error;
        nuevos.items = it.data ?? [];
      }
      setDatos((d) => ({ ...(d ?? {}), ...nuevos }));
      setError(null);
    } catch (e) {
      setError(mensajeError(e));
    }
  }, [id, editor, proyecto]);

  // Carga inicial (solo al cambiar de proyecto: `recargar` cambia con cada proyecto leído).
  useEffect(() => { recargar(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx = useMemo(() => (proyecto && datos ? { ...datos, proyecto, editor, recargar, hoy: hoy() } : null), [proyecto, datos, editor, recargar]);

  if (error && !ctx) return <p className="aviso error">No se pudieron leer los datos: {error}</p>;
  if (proyecto === null) return <><a className="volver" href="#/">← Proyectos</a><p className="aviso">No existe el proyecto o no tenés acceso.</p></>;
  if (!ctx) return <p className="aviso">Cargando…</p>;

  const visibles = PESTANAS.filter(([k]) => !['config', 'distribucion', 'cashflow', 'facturacion', 'aequora'].includes(k) || editor);
  const pedida = { movimientos: 'calendario', reembolsables: 'gastos', costos: 'gastos' }[pestana] ?? pestana;
  const actual = visibles.some(([k]) => k === pedida) ? pedida : 'resumen';
  return (
    <>
      <a className="volver" href="#/">← Proyectos</a>
      <div className="encabezado">
        <div>
          <div className="overline">{proyecto.cliente}</div>
          <h1>{proyecto.nombre}.</h1>
          <div className="filete" />
          <p className="aviso">
            {proyecto.contrato_nro && <>Contrato {proyecto.contrato_nro} · </>}
            {proyecto.pedido_nro && <>Pedido {proyecto.pedido_nro} · </>}
            Inicio {fecha(proyecto.fecha_inicio)} · Moneda {proyecto.moneda}
            {!editor && <> · <em>solo lectura</em></>}
          </p>
        </div>
      </div>
      {error && <p className="aviso error">{error}</p>}
      <nav className="pestanas">
        {visibles.map(([k, n]) => (
          <button key={k} className={k === actual ? 'activa' : ''} onClick={() => { window.location.hash = `#/p/${id}/${k}`; }}>{n}</button>
        ))}
      </nav>
      {actual === 'resumen' && <Resumen ctx={ctx} />}
      {actual === 'calendario' && <><Calendario ctx={ctx} /><Movimientos ctx={ctx} /></>}
      {actual === 'gastos' && <Gastos ctx={ctx} />}
      {actual === 'tc' && <TipoCambio ctx={ctx} />}
      {actual === 'certificados' && <Certificados ctx={ctx} />}
      {actual === 'facturacion' && <FacturacionPersonal ctx={ctx} />}
      {actual === 'distribucion' && <Distribucion ctx={ctx} />}
      {actual === 'cashflow' && <Cashflow ctx={ctx} />}
      {actual === 'aequora' && <CertificacionAequora ctx={ctx} />}
      {actual === 'config' && <Configuracion ctx={ctx} />}
    </>
  );
}
