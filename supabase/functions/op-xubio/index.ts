// Xubio para Otros Proyectos (API 1.1, OAuth2 client_credentials). Usa los mismos secretos que la función
// "xubio" de Loading Masters (XUBIO_CLIENT_ID, XUBIO_SECRET_ID), que viven solo en Supabase.
// Todo corre con el token del usuario: solo quien puede editar Otros Proyectos (op_puede_editar) y con RLS.
// Acciones:
// - "opciones": clientes, productos de venta, puntos de venta, centros de costo y monedas, para configurar.
// - "enviar-presupuesto": crea (o actualiza) en Xubio el presupuesto de un certificado: un ítem por el neto
//   de la HES (o del certificado) en USD con IVA del producto. La factura se hace en Xubio desde el presupuesto.
// - "buscar-factura": facturas de venta al cliente desde el inicio del período, para completar N.º y fecha.
import { createClient } from 'npm:@supabase/supabase-js@2';

const BASE = 'https://xubio.com/API/1.1';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function token() {
  const id = Deno.env.get('XUBIO_CLIENT_ID');
  const secreto = Deno.env.get('XUBIO_SECRET_ID');
  if (!id || !secreto) throw new Error('Faltan los secretos XUBIO_CLIENT_ID y XUBIO_SECRET_ID en Supabase');
  const r = await fetch(`${BASE}/TokenEndpoint`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${id}:${secreto}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`Xubio no dio el token (${r.status}): ${d.error_description ?? d.error ?? 'sin detalle'}`);
  return d.access_token as string;
}

async function xubio(tk: string, ruta: string, metodo = 'GET', cuerpo?: unknown) {
  const r = await fetch(`${BASE}${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${tk}`, Accept: 'application/json', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
  });
  // Xubio manda UTF-8 aunque el encabezado diga otra cosa.
  const texto = new TextDecoder('utf-8').decode(await r.arrayBuffer());
  if (!r.ok) throw new Error(`${ruta} respondió ${r.status}: ${texto.slice(0, 300)}`);
  return texto ? JSON.parse(texto) : null;
}

const lista = (x: unknown) => (Array.isArray(x) ? x : x ? [x] : []);
const nombre = (x: any) => x?.nombre ?? x?.razonSocial ?? x?.codigo ?? null;
const idDe = (x: any) => x?.ID ?? x?.id ?? Object.entries(x ?? {}).find(([k, v]) => /id$/i.test(k) && typeof v === 'number')?.[1] ?? null;
const selector = (x: { id: number; nombre: string } | null) => (x ? { ID: x.id, id: x.id, nombre: x.nombre } : null);
const redondear = (n: number) => Math.round(n * 100) / 100;
const dma = (iso: string) => iso.split('-').reverse().join('/');

async function opciones() {
  const tk = await token();
  const [clientes, productos, puntos, centros, monedas] = await Promise.all([
    xubio(tk, '/clienteBean'), xubio(tk, '/ProductoVentaBean'), xubio(tk, '/puntoVentaBean'),
    xubio(tk, '/centroDeCostoBean').catch(() => []), xubio(tk, '/monedaBean').catch(() => []),
  ]);
  return {
    clientes: lista(clientes).map((c: any) => ({ id: c.cliente_id ?? idDe(c), nombre: c.razonSocial || c.nombre, cuit: c.identificacionTributaria?.numero ?? c.cuit ?? null })),
    productos: lista(productos).filter((p: any) => p.activo !== false && p.activo !== 0).map((p: any) => ({ id: p.productoid ?? idDe(p), nombre: p.nombre, codigo: p.codigo ?? null, iva: p.tasaIva?.porcentaje ?? null })),
    puntosDeVenta: lista(puntos).map((p: any) => ({ id: p.puntoVentaId ?? idDe(p), nombre: `${p.nombre}${p.puntoVenta ? ` (${p.puntoVenta})` : ''}` })),
    centrosDeCosto: lista(centros).map((c: any) => ({ id: idDe(c), nombre: nombre(c) })).filter((c: any) => c.id != null),
    monedas: lista(monedas).map((m: any) => ({ id: idDe(m), nombre: nombre(m) })).filter((m: any) => m.id != null),
  };
}

async function datosCertificado(sb: any, certificadoId: string) {
  const { data: c, error } = await sb.from('op_certificados')
    .select('id, proyecto_id, numero, estado, desde, hasta, total, hes_total, hes_nro, xubio').eq('id', certificadoId).maybeSingle();
  if (error) throw error;
  if (!c) throw new Error('No se encontró el certificado');
  if (c.estado === 'borrador') throw new Error('El certificado todavía es un borrador: presentalo primero');
  const { data: p, error: e2 } = await sb.from('op_proyectos').select('id, nombre, datos').eq('id', c.proyecto_id).maybeSingle();
  if (e2) throw e2;
  const cfg = p?.datos?.xubio ?? {};
  return { c, p, cfg };
}

async function enviarPresupuesto(sb: any, email: string | null, a: any) {
  const { c, p, cfg } = await datosCertificado(sb, a.certificadoId);
  const faltan = ['cliente', 'producto', 'puntoVenta'].filter((k) => !cfg[k]?.id);
  if (faltan.length) throw new Error(`Falta configurar en Xubio (Configuración del proyecto): ${faltan.join(', ')}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(a.fechaEmision ?? ''))) throw new Error('Falta la fecha de emisión');
  const tc = Number(a.tc);
  if (!(tc > 0)) throw new Error('Falta el tipo de cambio');
  // Se factura por el total de la HES; si no hay HES, por el certificado. Se toma de la base, no del navegador.
  const neto = redondear(Number(c.hes_total ?? c.total));
  if (!(neto > 0)) throw new Error('El certificado no tiene importe');

  const tk = await token();
  let moneda = cfg.moneda?.id ? cfg.moneda : null;
  if (!moneda) {
    const m = lista(await xubio(tk, '/monedaBean').catch(() => [])).find((x: any) => /d[oó]lar|usd|u\$s/i.test(`${nombre(x)} ${x.codigo ?? ''}`));
    if (m) moneda = { id: idDe(m), nombre: nombre(m) };
  }
  if (!moneda?.id) throw new Error('No encontré la moneda dólar en Xubio: elegila en la configuración');

  const descripcion = String(a.item || `Servicio ${p?.nombre ?? ''} – Certificado N.º ${c.numero} – período ${dma(c.desde)} al ${dma(c.hasta)}`).slice(0, 250);
  const cuerpo = {
    externalId: `op-${c.id}`,
    cliente: selector(cfg.cliente),
    puntoVenta: selector(cfg.puntoVenta),
    fecha: a.fechaEmision,
    fechaVto: a.fechaEmision,
    condicionDePago: 1,
    moneda: selector(moneda),
    cotizacion: tc,
    descripcion: String(a.observaciones ?? '').slice(0, 1000),
    transaccionProductoItems: [{
      producto: selector(cfg.producto),
      ...(cfg.centroDeCosto?.id ? { centroDeCosto: selector(cfg.centroDeCosto) } : {}),
      descripcion,
      cantidad: 1,
      // Xubio toma "precio" como neto y le suma el IVA del producto.
      precio: neto,
      importe: neto,
      total: redondear(neto * 1.21),
    }],
  };
  const previo = c.xubio?.transaccion_id;
  const res = previo
    ? await xubio(tk, `/presupuestoBean/${previo}`, 'PUT', { ...cuerpo, transaccionid: previo })
    : await xubio(tk, '/presupuestoBean', 'POST', cuerpo);
  let r = lista(res)[0] ?? {};
  const tid = r.transaccionid ?? previo;
  if (tid && r.importetotal == null) r = { ...r, ...(lista(await xubio(tk, `/presupuestoBean/${tid}`).catch(() => null))[0] ?? {}) };
  if (!tid) throw new Error('Xubio no devolvió el número de transacción del presupuesto');
  const fila = {
    transaccion_id: tid, numero: r.numeroDocumento ?? c.xubio?.numero ?? '', total: r.importetotal ?? null,
    moneda: nombre(r.moneda) ?? moneda.nombre, cotizacion: r.cotizacion ?? tc, neto, enviado_at: new Date().toISOString(), enviado_por: email,
  };
  const { error } = await sb.from('op_certificados').update({ xubio: fila }).eq('id', c.id);
  if (error) throw error;
  return { ...fila, actualizado: !!previo };
}

const TIPOS_FACTURA: Record<number, string> = { 1: 'Factura', 10: 'Factura de Crédito MiPyME' };

async function buscarFactura(sb: any, a: any) {
  const { c, cfg } = await datosCertificado(sb, a.certificadoId);
  if (!cfg.cliente?.id) throw new Error('Falta configurar el cliente de Xubio');
  const totalUsd = Number(a.total);
  const tk = await token();
  const todas: any[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await xubio(tk, `/v2/comprobanteVentaBean?fechaDesde=${c.desde}&pagina=${pagina}&limitePagina=100`);
    const regs = lista(r?.registros ?? r);
    todas.push(...regs);
    if (regs.length < 100) break;
  }
  const palabra = String(cfg.cliente.nombre ?? '').split(/\s+/).find((w: string) => w.length >= 4) ?? '';
  const candidatas = todas
    .filter((x) => TIPOS_FACTURA[Number(x.tipo)])
    .filter((x) => Number(x.cliente?.ID ?? x.cliente?.id) === Number(cfg.cliente.id) || (palabra && new RegExp(palabra, 'i').test(nombre(x.cliente) ?? '')))
    .map((x) => {
      const total = Number(x.importetotal ?? 0);
      const cot = Number(x.cotizacion) || 0;
      const coincide = totalUsd > 0 && (Math.abs(total - totalUsd) <= 1 || (cot > 1 && Math.abs(total / cot - totalUsd) <= 1));
      return {
        transaccionId: x.transaccionid ?? null, numero: x.numeroDocumento ?? '', cliente: nombre(x.cliente), tipo: TIPOS_FACTURA[Number(x.tipo)],
        fecha: String(x.fecha ?? '').slice(0, 10), total, moneda: nombre(x.moneda), cotizacion: cot || null, cae: x.CAE ?? null, coincide,
      };
    })
    .sort((x, y) => Number(y.coincide) - Number(x.coincide) || y.fecha.localeCompare(x.fecha));
  return { revisadas: todas.length, candidatas };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false },
    });
    const { data: puede, error } = await sb.rpc('op_puede_editar');
    if (error || !puede) return responder({ error: 'No tenés permiso para usar Xubio desde Otros Proyectos' }, 403);
    const { data: { user } } = await sb.auth.getUser();
    const cuerpo = await req.json().catch(() => ({}));
    const { accion } = cuerpo;
    if (accion === 'opciones') return responder(await opciones());
    if (accion === 'enviar-presupuesto') return responder(await enviarPresupuesto(sb, user?.email ?? null, cuerpo));
    if (accion === 'buscar-factura') return responder(await buscarFactura(sb, cuerpo));
    return responder({ error: `Acción desconocida: ${accion}` }, 400);
  } catch (e) {
    return responder({ error: (e as Error).message }, 500);
  }
});
