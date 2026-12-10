/* ==========================================================================
   FIREBASE — INICIALIZAÇÃO AUTH + FIRESTORE
   ========================================================================== */

import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// console.log('DEBUG FIREBASE:', {
//   hasKey: Boolean(import.meta.env.VITE_FIREBASE_API_KEY),
//   keyLen: import.meta.env.VITE_FIREBASE_API_KEY?.length,
//   projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
// });

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const firestore = getFirestore(app);