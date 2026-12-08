import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspaceExcelPath = path.resolve(__dirname, '..', 'Contact Details.xlsx');

function liveExcelMiddlewarePlugin() {
  return {
    name: 'live-excel-middleware',
    configureServer(server) {
      server.middlewares.use('/api/live-excel', (_req, res, next) => {
        if (!fs.existsSync(workspaceExcelPath)) {
          return next();
        }
        try {
          const buffer = fs.readFileSync(workspaceExcelPath);
          res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
          res.setHeader('Cache-Control', 'no-store');
          res.end(buffer);
        } catch (err) {
          res.statusCode = 500;
          res.end(err.message);
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), liveExcelMiddlewarePlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
