import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase.js';
import { mensajeError } from './lib/formato.js';
import Lista from './pantallas/Lista.jsx';
import Proyecto from './pantallas/Proyecto.jsx';

function useRuta() {
  const [ruta, setRuta] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const f = () => setRuta(window.location.hash || '#/');
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return ruta;
}

export default function App() {
  const [sesion, setSesion] = useState(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSesion(data?.session ?? null), () => setSesion(null));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSesion(s));
    return () => data?.subscription?.unsubscribe();
  }, []);
  const ruta = useRuta();

  return (
    <div className="app">
      <header className="barra">
        <a href="#/" className="marca"><img src="/terramare-azul.png" alt="TERRAMARE" /></a>
        <div className="barra-titulo">
          <div className="overline">Otros Proyectos</div>
          <div className="barra-sub">Personal por día, reembolsables y certificación mensual al cliente</div>
        </div>
        <div className="usuario">
          <a className="volver-portal" href="https://integra.home.terra-mare.com.ar">← Portal</a>
          {sesion && <><span className="usuario-mail">{sesion.user?.email}</span>
            <button className="terciario" onClick={() => supabase.auth.signOut()}>Salir</button></>}
        </div>
      </header>
      {sesion === undefined ? null : sesion ? <Modulo ruta={ruta} /> : <Ingreso />}
    </div>
  );
}

function Ingreso() {
  const [email, setEmail] = useState('');
  const [clave, setClave] = useState('');
  const [aviso, setAviso] = useState(null);
  const [enviando, setEnviando] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    setAviso(null);
    setEnviando(true);
    try {
      const r = await supabase.auth.signInWithPassword({ email, password: clave });
      if (r.error) setAviso(r.error.message === 'Invalid login credentials' ? 'Email o contraseña incorrectos.' : r.error.message);
    } catch (err) {
      setAviso(mensajeError(err));
    } finally {
      setEnviando(false);
    }
  }
  return (
    <main className="ingreso">
      <h1>Ingresar.</h1>
      <div className="filete" />
      <p className="aviso">Es la misma cuenta del portal de Terra Mare.</p>
      <form onSubmit={enviar}>
        <label>Email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Contraseña<input type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} /></label>
        <button disabled={enviando}>{enviando ? 'Ingresando…' : 'Ingresar'}</button>
      </form>
      {aviso && <p className="aviso error">{aviso}</p>}
    </main>
  );
}

function Modulo({ ruta }) {
  const [acceso, setAcceso] = useState(undefined);
  useEffect(() => {
    let vivo = true;
    Promise.all([supabase.rpc('op_puede_ver'), supabase.rpc('op_puede_editar')])
      .then(([v, e]) => { if (vivo) setAcceso(v.data ? { editor: !!e.data } : null); })
      .catch(() => { if (vivo) setAcceso(null); });
    return () => { vivo = false; };
  }, []);

  if (acceso === undefined) return <main><p className="aviso">Cargando…</p></main>;
  if (acceso === null) return (
    <main>
      <h1>Sin acceso.</h1><div className="filete" />
      <p className="aviso">Tu cuenta no tiene habilitado Otros Proyectos. Pedí el acceso desde el panel de Administración del portal Terra Mare.</p>
    </main>
  );
  const p = ruta.match(/^#\/p\/([\w-]+)(?:\/([\w-]+))?/);
  return (
    <main>
      {p ? <Proyecto key={p[1]} id={p[1]} pestana={p[2] ?? 'resumen'} editor={acceso.editor} /> : <Lista editor={acceso.editor} />}
    </main>
  );
}
