import type { SupportRequest, SupportRequestType } from '../src/types.js';
import { cleanLine } from './settings.ts';

/** Users can have at most this many unanswered requests at the same time. */
export const MAX_OPEN_REQUESTS = 3;
export const MAX_REQUESTED_LIMIT = 100;

const TYPES: SupportRequestType[] = ['bot_limit', 'feature_limit', 'general'];

export interface SupportInput {
  type: SupportRequestType;
  requestedValue?: number;
  message: string;
}

/** Validates a "contact the administrators" request coming from a signed-in user. */
export function validateSupportInput(
  body: any,
  current: { botLimit: number; featureLimit: number }
): { ok: true; value: SupportInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Request body must be a JSON object.' };
  if (!TYPES.includes(body.type)) return { ok: false, error: 'Choose what you need help with.' };
  const message = cleanMultiline(body.message, 1000);
  if (message.length < 10) return { ok: false, error: 'Tell us a bit more (at least 10 characters).' };

  const value: SupportInput = { type: body.type, message };
  if (body.type === 'bot_limit' || body.type === 'feature_limit') {
    const have = body.type === 'bot_limit' ? current.botLimit : current.featureLimit;
    const asked = Number(body.requestedValue);
    if (!Number.isInteger(asked)) return { ok: false, error: 'Enter the limit you need as a whole number.' };
    if (asked <= have) return { ok: false, error: `You already have a limit of ${have}. Ask for a higher number.` };
    if (asked > MAX_REQUESTED_LIMIT) return { ok: false, error: `Requests above ${MAX_REQUESTED_LIMIT} need a conversation. Choose "Something else" and explain your use case.` };
    value.requestedValue = asked;
  }
  return { ok: true, value };
}

/** Keeps line breaks (max 2 in a row), drops control characters. */
export function cleanMultiline(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

export interface Resolution {
  action: 'approve' | 'reject';
  note?: string;
  /** For approved limit requests: the limit to grant. */
  value?: number;
}

/** Validates an administrator's decision about an open request. */
export function validateResolution(body: any, request: SupportRequest): { ok: true; value: Resolution } | { ok: false; error: string } {
  if (request.status !== 'open') return { ok: false, error: `This request is already ${request.status}.` };
  if (!body || (body.action !== 'approve' && body.action !== 'reject')) return { ok: false, error: 'Choose approve or reject.' };
  const note = cleanLine(body.note, 500);
  const out: Resolution = { action: body.action, note: note || undefined };
  if (body.action === 'approve' && (request.type === 'bot_limit' || request.type === 'feature_limit')) {
    const value = body.value === undefined || body.value === null || body.value === '' ? request.requestedValue : Number(body.value);
    if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 999) {
      return { ok: false, error: 'The granted limit must be a whole number between 1 and 999.' };
    }
    out.value = value as number;
  }
  return { ok: true, value: out };
}

/** Which field on the user document a limit request changes. */
export const LIMIT_FIELD: Partial<Record<SupportRequestType, 'botLimit' | 'featureLimit'>> = {
  bot_limit: 'botLimit',
  feature_limit: 'featureLimit',
};
