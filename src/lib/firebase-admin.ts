import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/**
 * Initialisation PARESSEUSE : le SDK n'est créé qu'au premier appel réel.
 * Sans ça, `next build` plante dès qu'une variable manque (déploiement preview
 * sans les secrets de prod, build local…), alors qu'aucune page n'interroge
 * Firestore pendant la compilation.
 */
let app: App | null = null;

function getAdminApp(): App {
  if (app) return app;
  if (getApps().length) return (app = getApps()[0]);
  const b64 = process.env.FIREBASE_ADMIN_SDK_B64;
  if (!b64) throw new Error("FIREBASE_ADMIN_SDK_B64 not set in environment");
  const raw = JSON.parse(Buffer.from(b64, "base64").toString("utf-8")) as {
    project_id: string;
    private_key: string;
    client_email: string;
  };
  app = initializeApp({
    credential: cert({ projectId: raw.project_id, privateKey: raw.private_key, clientEmail: raw.client_email }),
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || raw.project_id,
  });
  return app;
}

/** Objet qui crée le service au premier accès et lie ses méthodes. */
function lazy<T extends object>(make: () => T): T {
  let inst: T | null = null;
  return new Proxy({} as T, {
    get(_t, prop) {
      inst ??= make();
      const v = Reflect.get(inst, prop, inst);
      return typeof v === "function" ? v.bind(inst) : v;
    },
  });
}

export const adminAuth: Auth = lazy(() => getAuth(getAdminApp()));
export const adminDb: Firestore = lazy(() => getFirestore(getAdminApp()));
