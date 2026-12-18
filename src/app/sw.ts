/// <reference lib="webworker" />
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, ExpirationPlugin, NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // Une nouvelle version attend que l'utilisateur accepte (message SKIP_WAITING envoyé
  // par UpdateProvider) ou que toutes les fenêtres soient fermées : jamais de bascule en pleine chanson.
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Médias et API sensibles : jamais mis en cache automatiquement.
    // Seul le bouton « Télécharger » les range (cache "mkaraks-media", géré par l'app).
    { matcher: ({ url }) => url.pathname.startsWith("/media/"), handler: new NetworkOnly() },
    { matcher: ({ url }) => url.pathname.startsWith("/api/"), handler: new NetworkOnly() },
    // Pages de connexion Firebase servies sous mkaraks.com (voir next.config.ts) : jamais en cache.
    { matcher: ({ url }) => url.pathname.startsWith("/__/"), handler: new NetworkOnly() },
    // Morceaux JS de Next (noms versionnés, donc immuables) : gardés durablement,
    // y compris le décodeur Opus de secours (≈ 4 Mo, trop gros pour le précache).
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/_next/static/chunks/"),
      handler: new CacheFirst({
        cacheName: "mkaraks-js",
        plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 })],
      }),
    },
    // Polices Google hébergées avec l'application : gardées un an pour fonctionner hors ligne.
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/_next/static/media/"),
      handler: new CacheFirst({
        cacheName: "mkaraks-fonts",
        plugins: [new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 365 })],
      }),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [{ url: "/hors-ligne", matcher: ({ request }) => request.destination === "document" }],
  },
});

serwist.addEventListeners();
