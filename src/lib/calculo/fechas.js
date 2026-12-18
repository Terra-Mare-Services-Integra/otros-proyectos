// Fechas como texto ISO 'AAAA-MM-DD' (sin hora ni zona), para que no haya corrimientos por huso horario.
const DIA = 864e5;
const ms = (iso) => Date.parse(`${iso}T00:00:00Z`);

export const esFecha = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(ms(s)) &&
  new Date(ms(s)).toISOString().slice(0, 10) === s;

export const sumarDias = (iso, n) => new Date(ms(iso) + n * DIA).toISOString().slice(0, 10);

/** Días corridos entre dos fechas, ambas incluidas (hasta − desde + 1). */
export const diasEntre = (desde, hasta) => Math.round((ms(hasta) - ms(desde)) / DIA) + 1;

/** 0 = domingo … 6 = sábado. */
export const diaSemana = (iso) => new Date(ms(iso)).getUTCDay();

export const menor = (a, b) => (a < b ? a : b);
export const mayor = (a, b) => (a > b ? a : b);

export const ultimoDiaDelMes = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** Lista de fechas de desde a hasta, ambas incluidas. */
export function rangoFechas(desde, hasta) {
  const fechas = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) fechas.push(f);
  return fechas;
}

/** Redondeo a 2 decimales como ROUND() de Excel (mitad hacia afuera), sin errores de coma flotante. */
export function round2(x) {
  const v = Number(x);
  if (!Number.isFinite(v)) return 0;
  return (Math.sign(v) * Math.round(Number((Math.abs(v) * 100).toPrecision(15)))) / 100;
}

/** Suma redondeada a centavos. */
export const sumar = (lista, f = (x) => x) => round2(lista.reduce((a, x) => a + Number(f(x) ?? 0), 0));
