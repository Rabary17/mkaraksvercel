/**
 * Écran d'erreur autonome (styles en ligne, aucune dépendance) pour les cas où la mise en page
 * du site n'est pas disponible : erreur 500 servie telle quelle, ou mise en page racine cassée.
 */
export function PlainError({ digest, onRetry }: { digest?: string; onRetry?: () => void }) {
  const btn = { height: 48, padding: "0 24px", borderRadius: 999, fontWeight: 700, fontSize: 16, cursor: "pointer", fontFamily: "inherit" } as const;
  return (
    <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "#fff8ef", color: "#1d1033", fontFamily: "system-ui, sans-serif" }}>
      <div role="alert" style={{ maxWidth: 440, padding: 24, textAlign: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mkaraks-mascotte.svg" alt="" width={96} height={96} />
        <h1 style={{ fontSize: 28, margin: "16px 0 8px" }}>Oups, fausse note</h1>
        <p style={{ color: "#5b4c70", lineHeight: 1.5, margin: 0 }}>
          Cette page n’a pas pu se charger. Ce n’est pas de ta faute : réessaie dans un instant. Tes favoris et tes téléchargements ne sont pas touchés.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap", marginTop: 20 }}>
          {onRetry ? (
            <button onClick={onRetry} style={{ ...btn, background: "#ff2e7e", color: "#fff", border: 0 }}>Réessayer</button>
          ) : (
            // Rechargement complet : un simple lien suffit, sans JavaScript.
            <a href="" style={{ ...btn, display: "inline-flex", alignItems: "center", background: "#ff2e7e", color: "#fff", textDecoration: "none" }}>Réessayer</a>
          )}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" style={{ ...btn, display: "inline-flex", alignItems: "center", border: "1.6px solid #1d1033", color: "#1d1033", textDecoration: "none" }}>Accueil</a>
        </div>
        <p style={{ marginTop: 20, fontSize: 14, color: "#5b4c70" }}>
          Le problème continue ? <a href="/contact" style={{ color: "#ff2e7e", fontWeight: 700 }}>Écris-nous</a>
          {digest ? ` en indiquant le code ${digest}.` : "."}
        </p>
      </div>
    </div>
  );
}
