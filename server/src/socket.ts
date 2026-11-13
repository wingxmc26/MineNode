import { Server } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import { authenticate } from './middleware/auth.js';
import { hasPermission } from './lib/permissions.js';
import { col } from './lib/store.js';
import { manager } from './bots/manager.js';
import { logger } from './lib/logger.js';
import { config } from './config.js';

let io: Server | null = null;

export function attachSocket(httpServer: HttpServer): Server {
  io = new Server(httpServer, {
    cors: { origin: config.clientOrigin ? [config.clientOrigin] : false, credentials: true },
    maxHttpBufferSize: 1e5,
  });

  // Every socket must present a valid Firebase ID token. Nothing is trusted from the client except the token.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !token) return next(new Error('unauthorized'));
      socket.data.user = await authenticate(token);
      next();
    } catch (e: any) {
      next(new Error(e?.status === 403 ? 'forbidden' : 'unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as Awaited<ReturnType<typeof authenticate>>;
    socket.join(`user:${user.uid}`);
    let subs = 0;

    socket.on('bot:subscribe', async (botId: unknown, ack?: (r: unknown) => void) => {
      try {
        if (typeof botId !== 'string' || !botId || subs >= 20) return ack?.({ ok: false, error: 'Invalid request' });
        const snap = await col.bots.doc(botId).get();
        const d = snap.data() as any;
        const allowed = snap.exists && (d.ownerId === user.uid || hasPermission(user.role, 'bots.monitor'));
        if (!allowed) return ack?.({ ok: false, error: 'Bot not found' });
        socket.join(`bot:${botId}`);
        subs++;
        ack?.({ ok: true, snapshot: manager.snapshot(botId) });
      } catch (e: any) {
        logger.warn('socket subscribe failed', { error: e?.message });
        ack?.({ ok: false, error: 'Server error' });
      }
    });

    socket.on('bot:unsubscribe', (botId: unknown) => {
      if (typeof botId === 'string' && socket.rooms.has(`bot:${botId}`)) {
        socket.leave(`bot:${botId}`);
        subs = Math.max(0, subs - 1);
      }
    });
  });

  manager.setEmitter((room, ev, payload) => io?.to(room).emit(ev, payload));
  return io;
}

export function disconnectUser(uid: string) {
  io?.in(`user:${uid}`).disconnectSockets(true);
}

export const socketClientCount = () => io?.engine.clientsCount ?? 0;
