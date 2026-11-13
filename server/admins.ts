/**
 * Extra administrators, comma separated. A listed address becomes an administrator on sign-in, but only when
 * the email is verified (Google sign-in is, password sign-ups must click the verification link first).
 * Unlike ADMIN_EMAIL these accounts can still be suspended or changed by the primary administrator.
 */
export const ADMIN_EMAILS: string[] = (process.env.ADMIN_EMAILS ?? 'argongemini06@gmail.com,jakirteach323@gmail.com')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export const isListedAdmin = (email: string, emailVerified: boolean) =>
  emailVerified && ADMIN_EMAILS.includes(email.toLowerCase());
