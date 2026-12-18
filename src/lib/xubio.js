// Xubio desde la app: llama a la función op-xubio de Supabase, que guarda las credenciales y valida permisos.
import { supabase } from './supabase.js';

async function llamar(accion, datos = {}) {
  const { data, error } = await supabase.functions.invoke('op-xubio', { body: { accion, ...datos } });
  if (error) {
    // El cuerpo del error trae el detalle que devolvió la función.
    const detalle = await error.context?.json?.().catch(() => null);
    throw new Error(detalle?.error ?? error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export const opcionesXubio = () => llamar('opciones');
export const enviarPresupuestoXubio = (datos) => llamar('enviar-presupuesto', datos);
export const buscarFacturaXubio = (datos) => llamar('buscar-factura', datos);
