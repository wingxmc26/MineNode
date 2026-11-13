import { initializeApp, getApps, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

import firebaseConfig from '../firebase-applet-config.json';

// Keep the browser config and Admin SDK on the same Firebase project.
// Railway must provide FIREBASE_SERVICE_ACCOUNT_KEY as the full service-account
// JSON string. Never commit the private key to this repository.
const projectId =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  firebaseConfig.projectId;

const storageBucket =
  process.env.FIREBASE_STORAGE_BUCKET ||
  process.env.VITE_FIREBASE_STORAGE_BUCKET ||
  firebaseConfig.storageBucket;

let app;
try {
  const existing = getApps();
  if (existing.length) {
    app = existing[0];
  } else {
    const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

    if (rawServiceAccount) {
      const serviceAccount = JSON.parse(rawServiceAccount);
      if (serviceAccount.project_id && serviceAccount.project_id !== projectId) {
        throw new Error(
          `Firebase project mismatch: service account is for "${serviceAccount.project_id}", but app config is "${projectId}".`
        );
      }
      app = initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.project_id || projectId,
        storageBucket,
      });
      console.log(`[Firebase] Admin SDK initialized for project "${projectId}" with Service Account.`);
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'FIREBASE_SERVICE_ACCOUNT_KEY is missing. Add the new MineNode Firebase service-account JSON to Railway Variables.'
      );
    } else {
      app = initializeApp({
        credential: applicationDefault(),
        projectId,
        storageBucket,
      });
      console.log(`[Firebase] Admin SDK initialized for project "${projectId}" with application-default credentials.`);
    }
  }
} catch (error: any) {
  console.error('[Firebase] Admin SDK initialization failed:', error?.message || error);
  throw error;
}

export const db = getFirestore(app);
try {
  db.settings({ ignoreUndefinedProperties: true });
} catch {
  // Firestore settings can only be applied once per process.
}
export const auth = getAuth(app);
export const storage = getStorage(app);
export { FieldValue };
