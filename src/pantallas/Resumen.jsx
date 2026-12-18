import { useMemo } from 'react';
import { fecha, monto, nombreMes } from '../lib/formato.js';
import { filasResumen } from '../lib/proyecto.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';
import { sumar } from '../lib/calculo/fechas.js';
import { CATEGORIAS } from '../lib/calculo/certificacion.js';

function nombreFila(f) {
  if (f.certificado) return `Cert. N.º ${f.certificado.numero}`;
  return 'En curso';
}

export default function Resumen({ ctx }) {
  const filas = useMemo(() => filasResumen(ctx, ctx.hoy), [ctx]);
  const costos = !!ctx.parametros;
  const tot = (f) => sumar(filas, f);

  if (!filas.length) return <div className="vacio">Todavía no hay días ni comprobantes cargados.</div>;

  return (
    <>
      <section>
        <h3>Certificación por mes</h3>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>Certificado</th><th>Período</th><th>Estado</th>
                <th className="num">Tarifados</th><th className="num">Reembolsables</th><th className="num">Fee</th><th className="num">Total certificado</th>
                {costos && <><th className="num">Pago CM</th><th className="num">Aequora</th><th className="num">Margen bruto</th></>}
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.clave} className={f.certificado ? '' : 'apagada'}>
                  <td>{nombreFila(f)}<div className="ayuda">{nombreMes(f.hasta)}</div></td>
                  <td>{fecha(f.desde)} al {fecha(f.hasta)}</td>
                  <td>{f.certificado ? <span className={`chip estado-${f.certificado.estado}`}>{ESTADO_NOMBRE[f.certificado.estado]}</span> : <span className="chip alerta">A la fecha</span>}</td>
                  <td className="num">{monto(f.totales.tarifados)}</td>
                  <td className="num">{monto(f.totales.reembolsables)}</td>
                  <td className="num">{monto(f.totales.fee)}</td>
                  <td className="num fuerte">
                    {monto(f.totales.total)}
                    {f.certificado?.hes_total != null && Number(f.certificado.hes_total) !== Number(f.certificado.total) && (
                      <div className="ayuda">HES {monto(f.certificado.hes_total)}</div>
                    )}
                  </td>
                  {costos && <>
                    <td className="num">{monto(f.economia?.pagoCM)}</td>
                    <td className="num">{monto(f.economia?.aequora.aFacturar)}</td>
                    <td className="num fuerte">{monto(f.economia?.margen)}</td>
                  </>}
                </tr>
              ))}
              <tr className="total">
                <td colSpan={3}>Total</td>
                <td className="num">{monto(tot((f) => f.totales.tarifados))}</td>
                <td className="num">{monto(tot((f) => f.totales.reembolsables))}</td>
                <td className="num">{monto(tot((f) => f.totales.fee))}</td>
                <td className="num">{monto(tot((f) => f.totales.total))}</td>
                {costos && <>
                  <td className="num">{monto(tot((f) => f.economia?.pagoCM))}</td>
                  <td className="num">{monto(tot((f) => f.economia?.aequora.aFacturar))}</td>
                  <td className="num">{monto(tot((f) => f.economia?.margen))}</td>
                </>}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="ayuda">
          USD sin IVA. "En curso" = días y comprobantes cargados después del último certificado, hasta hoy.
          {costos && ' Margen bruto = tarifados + fee − pago CM − Aequora, antes de IIBB, impuesto a débitos y créditos y estructura.'}
        </p>
        {filas.some((f) => f.errores?.length) && (
          <ul className="alertas">{filas.flatMap((f) => f.errores ?? []).map((e) => <li key={e} className="rojo">{e}</li>)}</ul>
        )}
      </section>

      {costos && (
        <section>
          <h3>A facturar por cada Company Man / Aequora</h3>
          <div className="tabla-scroll">
            <table className="tabla">
              <thead>
                <tr><th>Beneficiario</th><th>Certificado</th><th className="num">Días</th><th className="num">A facturar a TM</th><th className="num">Retención</th><th className="num">Neto a cobrar</th><th>Observación</th></tr>
              </thead>
              <tbody>
                {filas.map((f) => [
                  ...(f.economia?.personas ?? []).map((p) => (
                    <tr key={`${f.clave}-${p.persona_id}`}>
                      <td>{p.nombre}<div className="ayuda">{CATEGORIAS[p.categoria]}{p.condicion_fiscal ? ` · ${p.condicion_fiscal}` : ''}</div></td>
                      <td>{nombreFila(f)} <span className="ayuda">{nombreMes(f.hasta)}</span></td>
                      <td className="num">{p.dias}</td>
                      <td className="num">{monto(p.aFacturar)}</td>
                      <td className="num">{monto(p.retencion)}</td>
                      <td className="num">{monto(p.neto)}</td>
                      <td className="ayuda">
                        {p.categoria === 'extranjero' && 'TM retiene el impuesto a beneficiarios del exterior.'}
                        {p.categoria === 'local' && (p.iva ? `Más IVA ${monto(p.iva)} (Responsable Inscripto).` : p.condicion_fiscal ? '' : 'Falta la condición fiscal: si es RI, se suma IVA.')}
                      </td>
                    </tr>
                  )),
                  f.economia && (
                    <tr key={`${f.clave}-aeq`} className="subtotal">
                      <td>Aequora (APP)</td>
                      <td>{nombreFila(f)} <span className="ayuda">{nombreMes(f.hasta)}</span></td>
                      <td className="num" />
                      <td className="num">{monto(f.economia.aequora.aFacturar)}</td>
                      <td className="num">{monto(0)}</td>
                      <td className="num">{monto(f.economia.aequora.neto)}</td>
                      <td className="ayuda">Por tipo de día según los parámetros de pago.</td>
                    </tr>
                  ),
                ])}
              </tbody>
            </table>
          </div>
          {filas.some((f) => f.economia?.errores?.length) && (
            <ul className="alertas">{[...new Set(filas.flatMap((f) => f.economia?.errores ?? []))].map((e) => <li key={e} className="rojo">{e}</li>)}</ul>
          )}
        </section>
      )}
    </>
  );
}
