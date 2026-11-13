import type { AuthUser } from '../middleware/auth.js';

/**
 * Subscription architecture. Plan changes must ONLY happen through:
 *   1) a verified payment-provider webhook (signature checked, then `users/{uid}.plan` updated), or
 *   2) an administrator action (audited).
 * No provider is configured, so checkout reports that honestly instead of simulating a payment.
 *
 * To connect a provider (e.g. Stripe): implement PaymentProvider, create a hosted-checkout session in
 * `createCheckout`, verify webhook signatures in `handleWebhook`, and switch `activeProvider` below.
 */
export interface PaymentProvider {
  name: string;
  createCheckout(user: AuthUser, planId: string): Promise<{ url: string }>;
  handleWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<{ uid: string; planId: string } | null>;
}

export const activeProvider: PaymentProvider | null = null;

export async function notImplementedCheckout(user: AuthUser, planId: string): Promise<{ status: number; body: unknown }> {
  if (!activeProvider) {
    return {
      status: 501,
      body: {
        error: 'Online payments are not enabled yet. No payment was taken and your plan has not changed. Contact support to arrange an upgrade.',
        code: 'PAYMENT_PROVIDER_NOT_CONFIGURED',
      },
    };
  }
  const { url } = await activeProvider.createCheckout(user, planId);
  return { status: 200, body: { url } };
}
