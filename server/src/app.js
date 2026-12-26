import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { migrate, pool } from './db.js';
import { startBus, stopBus } from './bus.js';
import { ensureAdmin } from './auth.js';
import { ensureDemo, onBall, startSimulator } from './matchService.js';
import { attachHub } from './hub.js';
import { api } from './api.js';
import { onNewBall, startCommentary } from './commentary.js';
import { onInningsEnd } from './summary.js';
import { initPush, onWicket } from './push.js';
import { randomDelivery } from './sim.js';

export async function start({ port = config.port } = {}) {
  await migrate();
  await startBus();
  await ensureDemo();
  await ensureAdmin();
  await initPush();
  for (const fn of [onNewBall, onInningsEnd, onWicket]) onBall(fn);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    // Bearer tokens, no cookies, so open CORS does not expose sessions.
    res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type' });
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use('/api', api);

  const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile(`${dist}/index.html`));
  }

  const server = createServer(app);
  const wss = attachHub(server);
  await new Promise((resolve) => server.listen(port, resolve));
  const stopCommentary = startCommentary();
  const stopSim = config.simEnabled ? startSimulator(config.ballIntervalMs, randomDelivery) : async () => {};

  return {
    port: server.address().port,
    async stop() {
      await stopSim();
      stopCommentary();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await new Promise((r) => setTimeout(r, 200)); // let ball listeners finish
      await stopBus();
      await pool.end();
    },
  };
}
