import { io, type Socket } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';
import { auth } from '../firebase';
import type { ChatLine, LogLine, Telemetry, BotStatus } from './types';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io({
      autoConnect: false,
      // Fresh token on every (re)connect so expired tokens never strand the socket.
      auth: (cb) => {
        auth.currentUser?.getIdToken().then((token) => cb({ token })).catch(() => cb({}));
      },
    });
  }
  return socket;
}
export const connectSocket = () => { const s = getSocket(); if (!s.connected) s.connect(); };
export const disconnectSocket = () => { socket?.disconnect(); };

export function useBotStatusFeed(onStatus: (p: { botId: string; status: BotStatus; nextReconnectAt: number | null }) => void) {
  const ref = useRef(onStatus);
  ref.current = onStatus;
  useEffect(() => {
    const s = getSocket();
    const h = (p: any) => ref.current(p);
    s.on('bot:status', h);
    return () => { s.off('bot:status', h); };
  }, []);
}

/** Live subscription to one bot: snapshot + telemetry + logs + chat. */
export function useLiveBot(botId: string | undefined) {
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [status, setStatus] = useState<BotStatus>('offline');
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!botId) return;
    const s = getSocket();
    const subscribe = () => {
      s.emit('bot:subscribe', botId, (r: any) => {
        if (!r?.ok) return;
        setConnected(true);
        if (r.snapshot) {
          setTelemetry(r.snapshot.telemetry);
          setLogs(r.snapshot.logs);
          setChat(r.snapshot.chat);
          setStatus(r.snapshot.status);
        }
      });
    };
    const onT = (t: Telemetry) => { if (t.botId === botId) { setTelemetry(t); setStatus(t.status); } };
    const onS = (p: any) => { if (p.botId === botId) setStatus(p.status); };
    const onL = (l: LogLine) => setLogs((a) => [...a.slice(-299), l]);
    const onC = (c: ChatLine) => setChat((a) => [...a.slice(-199), c]);
    const onDisc = () => setConnected(false);
    s.on('connect', subscribe);
    s.on('disconnect', onDisc);
    s.on('bot:telemetry', onT);
    s.on('bot:status', onS);
    s.on('bot:log', onL);
    s.on('bot:chat', onC);
    connectSocket();
    if (s.connected) subscribe();
    return () => {
      s.emit('bot:unsubscribe', botId);
      s.off('connect', subscribe); s.off('disconnect', onDisc);
      s.off('bot:telemetry', onT); s.off('bot:status', onS); s.off('bot:log', onL); s.off('bot:chat', onC);
    };
  }, [botId]);

  return { telemetry, logs, chat, status, connected };
}
