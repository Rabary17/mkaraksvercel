import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import withSerwistInit from "@serwist/next";

/** Version publiée (package.json) + commit du build : affichés dans l'app et comparés à la version en ligne. */
const APP_VERSION: string = JSON.parse(readFileSync(join(__dirname, "package.json"), "utf8")).version;
const APP_BUILD = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7) || "local";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  cacheOnNavigation: true,
  // Enregistrement fait par UpdateProvider, qui propose la mise à jour au lieu de l'appliquer en douce.
  register: false,
  reloadOnOnline: false, // ne pas couper une chanson en cours au retour du réseau
  disable: process.env.NODE_ENV === "development",
  // La page hors ligne doit exister dans le cache dès l'installation du service worker.
  additionalPrecacheEntries: [{ url: "/hors-ligne", revision: process.env.VERCEL_GIT_COMMIT_SHA ?? String(Date.now()) }],
});

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
    NEXT_PUBLIC_APP_BUILD: APP_BUILD,
    NEXT_PUBLIC_APP_BUILD_DATE: new Date().toISOString(),
  },
  outputFileTracingRoot: __dirname,
  // firebase-admin (via jwks-rsa -> jose) casse si webpack l'empaquette : l'ESM
  // de jose se mélange avec le require() CommonJS de jwks-rsa. Laisser Node
  // le charger nativement au runtime plutôt que de le bundler.
  serverExternalPackages: ["firebase-admin", "ffmpeg-static"],
  // Binaire ffmpeg embarqué dans la fonction qui traite les fichiers déposés dans /admin.
  outputFileTracingIncludes: {
    "/api/admin/process": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/worker/karaoke/[jobId]": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/visuel/[id]": ["./src/assets/fonts/*.woff"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  /**
   * Connexion Google/Facebook servie sous le domaine du site : avec
   * NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=mkaraks.com, la fenêtre Google affiche
   * « mkaraks.com souhaite accéder… » au lieu de « mkaraks-d55b8.firebaseapp.com ».
   * (Ajouter https://mkaraks.com/__/auth/handler aux URI de redirection du client OAuth.)
   */
  async rewrites() {
    return [
      { source: "/__/auth/:path*", destination: "https://mkaraks-d55b8.firebaseapp.com/__/auth/:path*" },
      { source: "/__/firebase/:path*", destination: "https://mkaraks-d55b8.firebaseapp.com/__/firebase/:path*" },
    ];
  },
  // Les anciennes URLs WordPress terminent par "/" : on garde la compatibilité.
  trailingSlash: false,
};

export default withSerwist(nextConfig);
