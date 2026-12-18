# Otros Proyectos · Terra Mare

Proyectos puntuales de Terra Mare Services S.A. sin módulo propio: personal por día + reembolsables +
certificación mensual al cliente. Primer proyecto: **Company Man VMOS**.

- React + Vite sobre el Supabase de Terra Mare (mismo login que el portal). Tablas `op_*`.
- Accesos en `tm_accesos.modulos`: `proyectos` (ve, sin costos) / `proyectos-edita` (carga y ve costos).
- Tipo de cambio: `serie_usd` (BNA divisa vendedor, la sincroniza Loading Masters todos los días).

## Reglas
- El repo es **público**: tarifas, pagos, márgenes y datos reales viven en la base, nunca en el código.
  La semilla real y los tests contra los números reales van en `datos-locales/` y `test/local/` (ignorados por git).
- Migraciones en `supabase/migrations/`; se aplican con `npx supabase db query --linked -f <archivo>`
  desde el repo `loading-masters` (linkeado al Supabase de Terra Mare), nunca con `db push`.

## Comandos
```
npm test            # funciones de cálculo (números inventados)
npm run test:local  # contra el Certificado N.º 1 real (requiere datos-locales/)
npm run dev         # puerto 5191
```
