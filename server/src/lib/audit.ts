import { col, now } from './store.js';
import { logger } from './logger.js';

export async function audit(
  actor: { uid: string; email: string },
  action: string,
  target: { type: string; id: string } | null,
  meta?: Record<string, unknown>,
) {
  try {
    await col.auditLogs.add({
      at: now(),
      actorId: actor.uid,
      actorEmail: actor.email,
      action,
      targetType: target?.type ?? null,
      targetId: target?.id ?? null,
      meta: meta ?? {},
    });
  } catch (e: any) {
    logger.error('audit write failed', { action, error: e?.message });
  }
}
