
import {
  initializeApp,
  getApps,
  cert,
  applicationDefault,
  type App,
} from 'firebase-admin/app';

import {
  getFirestore,
  FieldValue,
} from 'firebase-admin/firestore';

import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

import firebaseConfig from '../firebase-applet-config.json';

// ==========================================
// MINENODE - FIREBASE ADMIN CONFIGURATION
// ==========================================

const DATABASE_ID =
  process.env.FIREBASE_DATABASE_ID || '(default)';

const serviceAccountRaw =
  process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

const configuredProjectId =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  firebaseConfig.projectId;

const storageBucket =
  process.env.VITE_FIREBASE_STORAGE_BUCKET ||
  firebaseConfig.storageBucket;

// ==========================================
// PARSE SERVICE ACCOUNT
// ==========================================

function parseServiceAccount(raw: string) {
  try {
    const parsed = JSON.parse(raw);

    if (
      !parsed.project_id ||
      !parsed.client_email ||
      !parsed.private_key
    ) {
      throw new Error(
        'Service Account JSON is missing required fields.'
      );
    }

    parsed.private_key = parsed.private_key.replace(
      /\\n/g,
      '\n'
    );

    return parsed;
  } catch (error: any) {
    throw new Error(
      `Invalid FIREBASE_SERVICE_ACCOUNT_KEY: ${error.message}`
    );
  }
}

// ==========================================
// INITIALIZE FIREBASE APP
// ==========================================

function initializeFirebase(): App {
  const existingApp = getApps().find(
    app => app.name === '[DEFAULT]'
  );

  if (existingApp) {
    console.log(
      '[Firebase] Reusing existing Admin app:',
      existingApp.options.projectId
    );

    return existingApp;
  }

  let app: App;

  if (serviceAccountRaw) {
    const serviceAccount =
      parseServiceAccount(serviceAccountRaw);

    const projectId = serviceAccount.project_id;

    if (
      configuredProjectId &&
      configuredProjectId !== projectId
    ) {
      throw new Error(
        `[Firebase] Project ID mismatch! Service Account: ${projectId}, Config: ${configuredProjectId}`
      );
    }

    app = initializeApp({
      credential: cert(serviceAccount),
      projectId,
      storageBucket:
        storageBucket ||
        `${projectId}.firebasestorage.app`,
    });

    console.log(
      '[Firebase] Admin SDK initialized with Service Account.'
    );
  } else {
    if (process.env.RAILWAY_ENVIRONMENT) {
      throw new Error(
        '[Firebase] FIREBASE_SERVICE_ACCOUNT_KEY is missing in Railway Variables.'
      );
    }

    app = initializeApp({
      credential: applicationDefault(),
      projectId: configuredProjectId,
      storageBucket,
    });

    console.log(
      '[Firebase] Initialized with Application Default Credentials.'
    );
  }

  return app;
}

// ==========================================
// FIREBASE SERVICES
// ==========================================

const firebaseApp = initializeFirebase();

export const db = getFirestore(
  firebaseApp,
  DATABASE_ID
);

export const auth = getAuth(firebaseApp);

export const storage = getStorage(firebaseApp);

export { FieldValue };

// ==========================================
// FIRESTORE SETTINGS
// ==========================================

try {
  db.settings({
    ignoreUndefinedProperties: true,
  });
} catch (error: any) {
  console.warn(
    '[Firebase] Firestore settings:',
    error.message
  );
}

// ==========================================
// CONNECTION DIAGNOSTIC
// ==========================================

console.log('[Firebase Diagnostic]', {
  projectId: firebaseApp.options.projectId,
  databaseId: DATABASE_ID,
  serviceAccountConfigured: !!serviceAccountRaw,
  storageConfigured: !!storageBucket,
});

db.listCollections()
  .then(collections => {
    console.log(
      '[Firebase] Firestore connected successfully.',
      'Collections:',
      collections.map(collection => collection.id)
    );
  })
  .catch(error => {
    console.error(
      '[Firebase] Firestore connection FAILED:',
      {
        code: error.code,
        message: error.message,
        details: error.details,
      }
    );
  });
