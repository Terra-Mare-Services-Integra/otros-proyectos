// Gastos agrupados por Company Man: cada comprobante cae en un solo grupo (una persona, compartido o sin persona),
// así la suma de los grupos coincide siempre con el total del proyecto.
import { sumar } from './fechas.js';

export const COLUMNAS = ['R1', 'R2', 'R3', 'interno'];

const palabras = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const CONECTORES = new Set(['del', 'las', 'los', 'san', 'santa', 'von', 'van']);

/**
 * Personas nombradas en un texto ("Accidentes Personales Pérez"). Solo cuentan las palabras del nombre que
 * no comparte con otra persona del proyecto: si dos se llaman Juan, "Juan" solo no alcanza para asignar.
 */
export function personasEnTexto(texto, personal) {
  const enTexto = new Set(palabras(texto));
  const veces = new Map();
  const propias = (personal ?? []).map((p) => {
    const ws = [...new Set(palabras(p.nombre))].filter((w) => w.length >= 3 && !CONECTORES.has(w));
    ws.forEach((w) => veces.set(w, (veces.get(w) ?? 0) + 1));
    return [p.id, ws];
  });
  return propias.filter(([, ws]) => ws.some((w) => veces.get(w) === 1 && enTexto.has(w))).map(([id]) => id);
}

/** Personas de un gasto: las marcadas al cargarlo o, si no hay (los costos internos no tienen el dato), las que nombra el concepto. */
export function personasDeGasto(x, personal) {
  const conocidas = new Set((personal ?? []).map((p) => p.id));
  const marcadas = [...new Set(x.personas ?? [])].filter((id) => conocidas.has(id));
  if (marcadas.length) return { ids: marcadas, deducida: false };
  const ids = personasEnTexto(`${x.concepto ?? ''} ${x.notas ?? ''}`, personal);
  return { ids, deducida: ids.length > 0 };
}

const columnaDe = ({ tipo, x }) => (tipo === 'c' ? 'interno' : x.item);

function resumir(gastos) {
  const columnas = Object.fromEntries(COLUMNAS.map((k) => {
    const propios = gastos.filter((g) => columnaDe(g) === k);
    return [k, { cantidad: propios.length, usd: sumar(propios, (g) => g.x.importe_usd) }];
  }));
  return { columnas, usd: sumar(gastos, (g) => g.x.importe_usd) };
}

/**
 * gastos: [{ tipo: 'r' | 'c', x }]. Devuelve un grupo por persona (aunque no tenga gastos), los compartidos y los
 * sin persona. En cada persona, `compartidos` son los comprobantes que cubren también a otras: se muestran pero no se suman.
 */
export function gastosPorPersona(gastos, personal) {
  const clasificados = (gastos ?? []).map((g) => ({ ...g, ...personasDeGasto(g.x, personal) }));
  const grupo = (propios) => ({ gastos: propios, ...resumir(propios) });
  const varios = clasificados.filter((g) => g.ids.length > 1);
  return {
    personas: (personal ?? []).map((p) => {
      const compartidos = varios.filter((g) => g.ids.includes(p.id));
      return { persona: p, ...grupo(clasificados.filter((g) => g.ids.length === 1 && g.ids[0] === p.id)), compartidos, columnasCompartidas: resumir(compartidos).columnas };
    }),
    compartidos: grupo(varios),
    sinPersona: grupo(clasificados.filter((g) => !g.ids.length)),
    total: resumir(clasificados),
  };
}
