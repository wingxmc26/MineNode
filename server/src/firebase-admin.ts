import { initializeApp, cert, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { config, assertConfig } from './config.js';

assertConfig();

const app = getApps().length
  ? getApp()
  : initializeApp({
      credential: cert({
        projectId: config.firebase.projectId,
        clientEmail: config.firebase.clientEmail,
        privateKey: config.firebase.privateKey,
      }),
      projectId: config.firebase.projectId,
      storageBucket: config.firebase.storageBucket || undefined,
    });

export const adminAuth = getAuth(app);
export const db = getFirestore(app);
db.settings({ ignoreUndefinedProperties: true });

/** Returns the Storage bucket only when FIREBASE_STORAGE_BUCKET is configured. */
export function storageBucket() {
  return config.firebase.storageBucket ? getStorage(app).bucket() : null;
}
