import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getSongById } from "@/lib/catalogue";
import { MARK_SVG } from "@/components/brand/MkaraksMark";
import { visualTheme } from "@/lib/song-visual";

export const runtime = "nodejs";

/** Visuel carré (1080 px) d'un karaoké, pour Facebook et les aperçus de liens. Fond différent selon la chanson. */
let fonts: Promise<{ name: string; data: Buffer; weight: 700; style: "normal" }[]> | null = null;
const loadFonts = () =>
  (fonts ??= Promise.all(
    ["fredoka-latin-700-normal.woff", "fredoka-latin-ext-700-normal.woff"].map(async (f) => ({
      name: "Fredoka",
      data: await readFile(join(process.cwd(), "src/assets/fonts", f)),
      weight: 700 as const,
      style: "normal" as const,
    })),
  ));

const mark = (variant: "char" | "charLight") =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">${MARK_SVG[variant]}</svg>`).toString("base64")}`;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id.replace(/\.png$/, ""));
  const song = Number.isInteger(id) && id > 0 ? await getSongById(id).catch(() => null) : null;
  if (!song) return new Response("Introuvable", { status: 404 });

  const t = visualTheme(id);
  const dark = t.fg === "#ffffff";
  const title = song.title.length > 70 ? `${song.title.slice(0, 68)}…` : song.title;
  const size = title.length <= 14 ? 150 : title.length <= 26 ? 116 : title.length <= 44 ? 92 : 72;
  const artist = song.media.artist?.name ?? "";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: t.bg, color: t.fg, fontFamily: "Fredoka", position: "relative" }}>
        <div style={{ position: "absolute", top: -220, right: -200, width: 640, height: 640, borderRadius: 640, background: t.blob, opacity: 0.55, display: "flex" }} />
        <div style={{ position: "absolute", bottom: -260, left: -180, width: 560, height: 560, borderRadius: 560, background: t.accent, opacity: 0.28, display: "flex" }} />
        <div style={{ display: "flex" }}>
          <div style={{ display: "flex", background: t.accent, color: t.accent === "#ffffff" || t.accent === "#ffc93c" ? "#1d1033" : "#ffffff", fontSize: 40, padding: "14px 34px", borderRadius: 999, letterSpacing: 3 }}>
            NOUVEAU KARAOKÉ
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: size, lineHeight: 1.05, letterSpacing: -1 }}>{title}</div>
          {artist ? <div style={{ display: "flex", marginTop: 26, fontSize: 60, opacity: 0.85 }}>{artist}</div> : null}
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
            <img src={mark(dark ? "charLight" : "char")} width={150} height={150} />
            <div style={{ display: "flex", fontSize: 84, marginLeft: 14 }}>
              mkaraks<span style={{ color: t.accent }}>.</span>
            </div>
          </div>
          <div style={{ display: "flex", fontSize: 44, opacity: 0.9, whiteSpace: "nowrap" }}>mkaraks.com</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1080, fonts: await loadFonts(), headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } },
  );
}
