import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectDatabaseEmulator, getDatabase } from 'firebase/database';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

export function firebaseCliente() {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const authEmulator = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL;
  const firestoreEmulator = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST;
  const databaseEmulator = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_EMULATOR_HOST;
  const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL
    ?? (projectId?.startsWith('demo-') ? 'https://' + projectId + '-default-rtdb.firebaseio.com' : undefined);
  if (!projectId || !apiKey || !databaseURL || (projectId.startsWith('demo-') && (!authEmulator || !firestoreEmulator || !databaseEmulator))) {
    throw new Error('Configuração do Firebase indisponível.');
  }

  const existente = getApps().find((app) => app.name === 'telos-web');
  const app = existente ?? initializeApp({ projectId, apiKey, authDomain, databaseURL }, 'telos-web');
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  if (!existente && authEmulator) connectAuthEmulator(auth, authEmulator, { disableWarnings: true });
  if (!existente && firestoreEmulator) {
    const url = new URL(`http://${firestoreEmulator}`);
    connectFirestoreEmulator(firestore, url.hostname, Number(url.port));
  }
  const database = getDatabase(app);
  if (!existente && databaseEmulator) {
    const url = new URL(`http://${databaseEmulator}`);
    connectDatabaseEmulator(database, url.hostname, Number(url.port));
  }
  return { auth, firestore, database };
}
