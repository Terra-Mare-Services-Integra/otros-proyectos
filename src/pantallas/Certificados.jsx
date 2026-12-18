import { fecha, monto, tc as fTc } from '../lib/formato.js';
import { ESTADO_NOMBRE } from '../lib/calculo/seguimiento.js';

// Etapa 2: listado y estado. La generación (Excel VMOS + PDF firmado) y el seguimiento de HES/factura llegan en las etapas 3 y 4.
export default function Certificados({ ctx }) {
  const certs = [...ctx.certificados].sort((a, b) => b.numero - a.numero);
  return (
    <section>
      <p className="aviso">Generar, revisar y presentar certificados se habilita en la próxima etapa. Acá se ve el estado de los ya cargados.</p>
      {!certs.length ? <div className="vacio">Todavía no hay certificados.</div> : (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead>
              <tr>
                <th>N.º</th><th>Período</th><th>Estado</th><th className="num">Total certificado</th><th>HES</th><th className="num">Total HES</th>
                <th>Factura</th><th className="num">TC factura</th><th>Vencimiento</th><th>Cobro</th>
              </tr>
            </thead>
            <tbody>
              {certs.map((c) => (
                <tr key={c.id}>
                  <td className="fuerte">{c.numero}</td>
                  <td>{fecha(c.desde)} al {fecha(c.hasta)}</td>
                  <td><span className={`chip estado-${c.estado}`}>{ESTADO_NOMBRE[c.estado]}</span></td>
                  <td className="num">{monto(c.total)}</td>
                  <td className="mono">{c.hes_nro || '—'}</td>
                  <td className="num">{monto(c.hes_total)}{c.hes_total != null && Number(c.hes_total) !== Number(c.total) && <div className="ayuda rojo">dif. {monto(Number(c.hes_total) - Number(c.total))}</div>}</td>
                  <td className="mono">{c.factura_nro || '—'}{c.factura_fecha && <div className="ayuda">{fecha(c.factura_fecha)}</div>}</td>
                  <td className="num">{fTc(c.factura_tc)}{c.factura_tc_fecha && <div className="ayuda">BNA {fecha(c.factura_tc_fecha)}</div>}</td>
                  <td>{fecha(c.vencimiento)}</td>
                  <td>{c.cobro_fecha ? <span className="chip ok">Cobrado {fecha(c.cobro_fecha)}</span> : c.cobro_estimado ? <>Estimado {fecha(c.cobro_estimado)}</> : '—'}</td>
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
