import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// exceljs y @cantoo/pdf-lib se cargan a demanda: se pre-optimizan para que el servidor de desarrollo no recargue la página la primera vez.
export default defineConfig({ plugins: [react()], server: { port: 5191 }, optimizeDeps: { include: ['exceljs', '@cantoo/pdf-lib'] } });
