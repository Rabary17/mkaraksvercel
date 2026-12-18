import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";

/**
 * Côté navigateur, Firebase ne sert qu'à l'authentification (Google, Facebook,
 * e-mail). Toutes les données passent par les routes /api (SDK Admin) : les
 * règles Firestore interdisent tout accès direct (voir firestore.rules).
 */
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** Créé au premier appel (navigateur) : le prérendu des pages ne touche jamais Firebase. */
let auth: Auth | null = null;
export function clientAuth(): Auth {
  if (!auth) {
    auth = getAuth(getApps().length ? getApp() : initializeApp(firebaseConfig));
    auth.languageCode = "fr"; // e-mails Firebase (mot de passe, validation) en français
  }
  return auth;
}
