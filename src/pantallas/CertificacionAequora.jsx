import { useMemo, useState } from 'react';
import { fecha } from '../lib/formato.js';
import { ultimoDiaDelMes } from '../lib/calculo/fechas.js';
import { Mes } from './Calendario.jsx';
import FacturacionPersonal from './FacturacionPersonal.jsx';

const primeroDelMes = (iso) => `${iso.slice(0, 7)}-01`;
const mesSiguiente = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};
const menor = (a, b) => (a < b ? a : b);
const mayor = (a, b) => (a > b ? a : b);

/**
 * Reporte para Aequoramarine de un período: calendario de cada Company Man y lo que factura cada uno.
 * Solo lectura; se imprime o se guarda como PDF desde el navegador.
 */
export default function CertificacionAequora({ ctx }) {
  const inicioDefecto = primeroDelMes(ctx.hoy);
  const [desde, setDesde] = useState(inicioDefecto);
  const [hasta, setHasta] = useState(ctx.hoy);
  const valido = desde && hasta && desde <= hasta;

  // Los movimientos recortados al período; lo que sigue abierto se corta en "hasta" (o hoy).
  const ctxPeriodo = useMemo(() => {
    if (!valido) return null;
    const tope = menor(hasta, ctx.hoy);
    const movimientos = ctx.movimientos
      .filter((m) => m.desde <= hasta && (m.hasta ?? ctx.hoy) >= desde)
      .map((m) => ({ ...m, desde: mayor(m.desde, desde), hasta: m.hasta ? menor(m.hasta, hasta) : hasta < ctx.hoy ? hasta : null }));
    return { ...ctx, movimientos, hoy: tope, editor: false };
  }, [ctx, desde, hasta, valido]);

  const meses = useMemo(() => {
    if (!valido) return [];
    const r = [];
    for (let m = primeroDelMes(desde); m <= hasta; m = mesSiguiente(m)) r.push(m);
    return r.reverse();
  }, [desde, hasta, valido]);

  const personal = useMemo(
    () => (ctxPeriodo ? ctx.personal.filter((p) => ctxPeriodo.movimientos.some((m) => m.persona_id === p.id)) : []),
    [ctx.personal, ctxPeriodo],
  );

  return (
    <section className="reporte-aequora">
      <div className="encabezado no-imprimir">
        <div className="campos">
          <label>Desde<input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label>Hasta<input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          <button type="button" className="secundario" onClick={() => { setDesde(primeroDelMes(ctx.hoy)); setHasta(ultimoDiaDelMes(ctx.hoy)); }}>Mes actual</button>
        </div>
        <button type="button" onClick={() => window.print()}>Imprimir / PDF</button>
      </div>
      <h2 className="titulo-reporte">Certificación Aequoramarine · {ctx.proyecto.nombre} · {valido ? `del ${fecha(desde)} al ${fecha(hasta)}` : ''}</h2>
      {!valido ? <div className="vacio">Elegí un período válido.</div> : !personal.length ? <div className="vacio">Sin días en el período.</div> : (
        <>
          <h3>Calendario</h3>
          {meses.map((m) => (
            <Mes key={m} ctx={ctxPeriodo} mes={m} personal={personal} actual={false} editando={null} setEditando={() => {}} />
          ))}
          <h3>Facturación del personal</h3>
          <FacturacionPersonal ctx={ctxPeriodo} conPago={false} />
        </>
      )}
    </section>
  );
}
