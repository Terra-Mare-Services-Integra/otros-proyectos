// Días del personal: recorte al período, validaciones, días sin certificar y grilla del calendario.
import { diasEntre, esFecha, mayor, menor, rangoFechas } from './fechas.js';

export const TIPOS = ['mob', 'offshore', 'overlap', 'demob', 'standby'];

export const TIPO_NOMBRE = {
  mob: 'Mob (viaje de ida)',
  offshore: 'Offshore (embarcado)',
  overlap: 'Overlap (relevo)',
  demob: 'Demob (viaje de vuelta)',
  standby: 'Standby / Delay',
};

/** Letra del calendario por tipo de día (Mob y Demob se ven igual: viajando). '·' = sin certificar dentro del período de la persona. */
export const LETRA = { mob: 'V', offshore: 'E', overlap: 'R', demob: 'V', standby: 'S' };
export const SIN_CERTIFICAR = '·';

const FIN_ABIERTO = '9999-12-31';
const dma = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const finDe = (m) => m.hasta ?? FIN_ABIERTO;

/**
 * Recorta un movimiento a [desde, hasta]. Un movimiento en curso (hasta null) llega hasta el cierre.
 * Devuelve null si no hay días dentro del período.
 */
export function recortar(m, desde, hasta) {
  const d = mayor(m.desde, desde);
  const h = menor(m.hasta ?? hasta, hasta);
  return d <= h ? { ...m, desde: d, hasta: h, dias: diasEntre(d, h) } : null;
}

/** Movimientos del período, partidos al cierre: lo anterior a `desde` y lo posterior a `hasta` queda afuera. */
export const tramosDelPeriodo = (movimientos, desde, hasta) =>
  (movimientos ?? []).map((m) => recortar(m, desde, hasta)).filter(Boolean);

const sePisan = (a, b) => a.desde <= finDe(b) && b.desde <= finDe(a);

/** Errores de un movimiento contra los demás del proyecto (vacío = válido). */
export function validarMovimiento(m, otros = []) {
  const errores = [];
  if (!m?.persona_id) errores.push('Falta la persona.');
  if (!TIPOS.includes(m?.tipo)) errores.push('Tipo de día inválido.');
  if (!esFecha(m?.desde)) errores.push('La fecha desde es inválida.');
  if (m?.hasta != null && !esFecha(m.hasta)) errores.push('La fecha hasta es inválida.');
  if (esFecha(m?.desde) && esFecha(m?.hasta) && m.hasta < m.desde) errores.push('La fecha hasta es anterior a la fecha desde.');
  if (m?.certifica_como && m.tipo !== 'overlap') errores.push('"Certifica como" solo aplica a días de Overlap.');
  if (errores.length) return errores;
  const choque = otros.find((o) => o.id !== m.id && o.persona_id === m.persona_id && sePisan(o, m));
  if (choque) errores.push(`Se superpone con ${TIPO_NOMBRE[choque.tipo] ?? choque.tipo} del ${dma(choque.desde)} ${choque.hasta ? `al ${dma(choque.hasta)}` : 'en curso'}.`);
  return errores;
}

/** Pares de movimientos de una misma persona que se superponen. */
export function solapamientos(movimientos) {
  const lista = [...(movimientos ?? [])].sort((a, b) => a.desde.localeCompare(b.desde));
  const pares = [];
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      if (lista[i].persona_id === lista[j].persona_id && sePisan(lista[i], lista[j])) pares.push([lista[i], lista[j]]);
    }
  }
  return pares;
}

export const movimientoDelDia = (movimientos, personaId, fecha) =>
  (movimientos ?? []).find((m) => m.persona_id === personaId && m.desde <= fecha && fecha <= finDe(m)) ?? null;

/**
 * Períodos a bordo de una persona: empiezan con su primer movimiento (normalmente el Mob) y terminan con el Demob.
 * Un período sin Demob (en curso) llega hasta `tope`.
 */
export function periodosDePersona(movimientos, personaId, tope) {
  const propios = (movimientos ?? []).filter((m) => m.persona_id === personaId).sort((a, b) => a.desde.localeCompare(b.desde));
  const periodos = [];
  let actual = null;
  for (const m of propios) {
    if (!actual) actual = { desde: m.desde, hasta: null };
    if (m.tipo === 'demob') {
      actual.hasta = m.hasta ?? m.desde;
      periodos.push(actual);
      actual = null;
    }
  }
  if (actual) {
    const inicio = actual.desde;
    actual.hasta = propios.filter((m) => m.desde >= inicio).reduce((f, m) => mayor(f, m.hasta ?? tope ?? m.desde), inicio);
    periodos.push(actual);
  }
  return periodos.map((p) => ({ desde: p.desde, hasta: tope ? menor(p.hasta, tope) : p.hasta })).filter((p) => p.desde <= p.hasta);
}

/** Días dentro de un período a bordo que no tienen movimiento (no se certifican). */
export function diasSinCertificar(movimientos, personaId, tope) {
  const sin = [];
  for (const p of periodosDePersona(movimientos, personaId, tope)) {
    for (const f of rangoFechas(p.desde, p.hasta)) if (!movimientoDelDia(movimientos, personaId, f)) sin.push(f);
  }
  return sin;
}

/**
 * Grilla del calendario: una fila por persona y una celda por día de [desde, hasta].
 * `tope` = hasta dónde llega un movimiento en curso (normalmente hoy).
 */
export function filasCalendario({ movimientos, personal, desde, hasta, tope }) {
  const fechas = rangoFechas(desde, hasta);
  return (personal ?? []).map((p) => {
    const sin = new Set(diasSinCertificar(movimientos, p.id, tope));
    const celdas = fechas.map((fecha) => {
      const m = movimientoDelDia(movimientos, p.id, fecha);
      if (m && (m.hasta != null || fecha <= tope)) return { fecha, letra: LETRA[m.tipo], tipo: m.tipo, movimiento: m };
      if (sin.has(fecha)) return { fecha, letra: SIN_CERTIFICAR, tipo: 'sin_certificar', movimiento: null };
      return { fecha, letra: '', tipo: null, movimiento: null };
    });
    return { persona: p, celdas, dias: celdas.filter((c) => c.movimiento).length, sinCertificar: celdas.filter((c) => c.tipo === 'sin_certificar').length };
  });
}
