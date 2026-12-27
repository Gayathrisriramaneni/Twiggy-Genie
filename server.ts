/**
 * Twiggy Genie Full-Stack Express Server (Cloud Run / local dev & prod).
 */
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './src/server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = createApiApp();

  // Static production serving vs Vite dev middleware
  const distPath = path.resolve(__dirname, 'dist');
  const isProd =
    fs.existsSync(distPath) &&
    (process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE));
  if (isProd) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Twiggy Genie server:', err);
  process.exit(1);
});
