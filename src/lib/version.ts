/** Version de l'application embarquée dans ce build (voir next.config.ts et CHANGELOG.md). */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "0.0.0";
/** Commit Git du build (7 caractères) ; "local" hors Vercel. */
export const APP_BUILD = process.env.NEXT_PUBLIC_APP_BUILD ?? "local";
export const APP_BUILD_DATE = process.env.NEXT_PUBLIC_APP_BUILD_DATE ?? "";

export type VersionInfo = { version: string; build: string; builtAt: string };

export const CURRENT_VERSION: VersionInfo = { version: APP_VERSION, build: APP_BUILD, builtAt: APP_BUILD_DATE };

export function versionLabel(v: Pick<VersionInfo, "version" | "build"> = CURRENT_VERSION) {
  return v.build && v.build !== "local" ? `v${v.version} (${v.build})` : `v${v.version}`;
}
