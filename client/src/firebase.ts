import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, setPersistence, browserLocalPersistence } from 'firebase/auth';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string) || 'minenode-new.firebaseapp.com',
  projectId: (env.VITE_FIREBASE_PROJECT_ID as string) || 'minenode-new',
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string) || 'minenode-new.firebasestorage.app',
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string) || '20233706644',
  appId: (env.VITE_FIREBASE_APP_ID as string) || '1:20233706644:web:874ad0fbcc07d18d562881',
  measurementId: (env.VITE_FIREBASE_MEASUREMENT_ID as string) || 'G-26WLB55M2K',
};

/** True when the Web API Key has been provided (never invented — copy it from the Firebase console). */
export const firebaseConfigured = !!firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('PASTE_');

const app = getApps().length ? getApp() : initializeApp({ ...firebaseConfig, apiKey: firebaseConfig.apiKey || 'missing-api-key' });
export const auth = getAuth(app);
// Sessions persist across reloads and browser restarts.
setPersistence(auth, browserLocalPersistence).catch(() => undefined);
