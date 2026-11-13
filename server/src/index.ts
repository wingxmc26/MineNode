import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import './firebase-admin.js';
import { HttpError } from './lib/errors.js';
import { logger } from './lib/logger.js';
import { col } from './lib/store.js';
import { ensureSeed, resetStaleStatuses } from './seed.js';
import { attachSocket } from './socket.js';
import { manager } from './bots/manager.js';
import { toProfile } from './routes/bots.js';
import botsRouter from './routes/bots.js';
import adminRouter from './routes/admin.js';
import { featuresRouter, installedRouter } from './routes/features.js';
import { billingRouter, meRouter, publicRouter, supportRouter } from './routes/user.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1); // Railway terminates TLS in front of the app
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com'],
        'img-src': ["'self'", 'data:', 'https:'],
        'connect-src': ["'self'", 'wss:', 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://www.googleapis.com'],
      },
    },
  }),
);
app.use(compression());
if (config.clientOrigin) app.use(cors({ origin: [config.clientOrigin], credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  const t = Date.now();
  res.on('finish', () => { if (req.path.startsWith('/api') && req.path !== '/api/health') logger.info('http', { method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - t }); });
  next();
});

// Health check (no external calls, so Railway's probe is fast and never flaps on Firestore latency)
app.get('/api/health', (_req, res) => res.json({ status: 'ok', uptime: Math.floor(process.uptime()) }));

const limiter = (windowMs: number, max: number) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please slow down.' } });
app.use('/api', limiter(60_000, 300));
app.use('/api/bots/:id/chat', limiter(60_000, 30));
app.use('/api/bots/:id/start', limiter(60_000, 12));
app.use('/api/bots/:id/restart', limiter(60_000, 12));
app.use('/api/billing', limiter(60_000, 10));
app.use('/api/support/tickets', limiter(60_000, 20));

app.use('/api', publicRouter);
app.use('/api/me', meRouter);
app.use('/api/bots', botsRouter);
app.use('/api/features', featuresRouter);
app.use('/api/installed', installedRouter);
app.use('/api/support', supportRouter);
app.use('/api/billing', billingRouter);
app.use('/api/admin', adminRouter);
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

// Static frontend (built to dist/client). In dev the Vite server is used instead.
const clientDir = path.resolve(__dirname, '../client');
if (fs.existsSync(path.join(clientDir, 'index.html'))) {
  app.use(express.static(clientDir, { index: false, maxAge: '1h', setHeaders: (res, p) => { if (p.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } }));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
} else {
  logger.warn('Frontend build not found at dist/client – run "npm run build". API only.');
}

app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.details && typeof err.details === 'object' && !Array.isArray(err.details) ? err.details : {}) });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
  logger.error('unhandled error', { path: req.path, error: err?.message, stack: config.isProd ? undefined : err?.stack });
  res.status(500).json({ error: 'Something went wrong on our side.' });
});

const server = http.createServer(app);
attachSocket(server);

async function resumeBots() {
  const snap = await col.bots.where('desiredRunning', '==', true).get();
  for (const d of snap.docs) {
    const b = d.data() as any;
    const u = (await col.users.doc(b.ownerId).get()).data() as any;
    if (!u || u.status !== 'active') { await d.ref.update({ desiredRunning: false }); continue; }
    try {
      await manager.start(toProfile(d.id, b));
      logger.info('resumed bot', { botId: d.id });
    } catch (e: any) { logger.error('resume failed', { botId: d.id, error: e?.message }); }
    await new Promise((r) => setTimeout(r, 2000)); // stagger connections
  }
}

server.listen(config.port, '0.0.0.0', () => {
  logger.info(`MineNode listening on 0.0.0.0:${config.port}`);
  ensureSeed()
    .then(resetStaleStatuses)
    .then(resumeBots)
    .catch((e) => logger.error('startup tasks failed', { error: e?.message }));
});

let closing = false;
async function shutdown(sig: string) {
  if (closing) return;
  closing = true;
  logger.info(`${sig} received – shutting down`);
  await manager.shutdown().catch(() => undefined);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (e: any) => logger.error('unhandledRejection', { error: e?.message }));
process.on('uncaughtException', (e) => logger.error('uncaughtException', { error: e.message }));
