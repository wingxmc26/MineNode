const strip = (s: string) => s.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/^'([\s\S]*)'$/, '$1');

export const config = {
  port: Number(process.env.PORT) || 3000,
  isProd: process.env.NODE_ENV === 'production',
  clientOrigin: (process.env.CLIENT_ORIGIN || '').trim(),
  firebase: {
    projectId: (process.env.FIREBASE_PROJECT_ID || '').trim(),
    clientEmail: (process.env.FIREBASE_CLIENT_EMAIL || '').trim(),
    // Railway/.env store the key with literal "\n" sequences; convert to real newlines.
    privateKey: strip(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    storageBucket: (process.env.FIREBASE_STORAGE_BUCKET || '').trim(),
  },
  bootstrapAdmins: (process.env.BOOTSTRAP_ADMIN_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
};

export function assertConfig(): void {
  const missing: string[] = [];
  if (!config.firebase.projectId) missing.push('FIREBASE_PROJECT_ID');
  if (!config.firebase.clientEmail || config.firebase.clientEmail.startsWith('YOUR_')) missing.push('FIREBASE_CLIENT_EMAIL');
  if (!config.firebase.privateKey || !config.firebase.privateKey.includes('BEGIN PRIVATE KEY')) missing.push('FIREBASE_PRIVATE_KEY');
  if (missing.length) {
    throw new Error(
      `Missing or invalid environment variables: ${missing.join(', ')}. ` +
        'Create a Firebase service account (Project settings > Service accounts > Generate new private key) and set them.',
    );
  }
}
