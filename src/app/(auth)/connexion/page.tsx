"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Blobs, Logo } from "@/components/ui/Blobs";
import { useAuth } from "@/hooks/useAuth";
import { SocialButtons } from "@/components/auth/SocialButtons";

const LOST_PASSWORD_URL = process.env.NEXT_PUBLIC_LOST_PASSWORD_URL || "/mot-de-passe-oublie";

export default function LoginPage() {
  const router = useRouter();
  const { login, loginWithGoogle, loginWithFacebook, logout, loading, error, user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [suite, setSuite] = useState("/");
  const [refuse, setRefuse] = useState(false);

  useEffect(() => {
    // ?suite=/admin : retour à la page demandée (chemins internes uniquement).
    const params = new URLSearchParams(window.location.search);
    const s = params.get("suite");
    setSuite(s && s.startsWith("/") && !s.startsWith("//") ? s : "/");
    setRefuse(params.get("acces") === "refuse");
    setReady(true);
  }, []);

  // Connecté : retour à la page demandée, sauf si le serveur vient de la refuser à ce compte.
  useEffect(() => {
    if (ready && user && !refuse) router.replace(suite);
  }, [ready, user, refuse, suite, router]);

  if (user && !refuse) return null;

  if (user && refuse) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center px-4">
        <div className="w-full max-w-sm space-y-6">
          <Logo />
          <h1 className="text-2xl font-black">Accès refusé</h1>
          <p className="text-sm text-gray-600">
            Tu es connecté avec <strong>{user.email || "ce compte"}</strong>, mais ce compte n&apos;a pas accès au back-office. Connecte-toi avec un compte
            administrateur.
          </p>
          <button
            className="btn-primary w-full"
            onClick={async () => {
              await logout();
              window.location.assign(`/connexion?suite=${encodeURIComponent(suite)}`);
            }}
          >
            Changer de compte
          </button>
          <Link href="/" className="btn-outline w-full">
            Retour au site
          </Link>
        </div>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError(null);
    await login(email, password);
  }

  async function handleFacebookLogin() {
    setLocalError(null);
    await loginWithFacebook();
  }

  async function handleGoogleLogin() {
    setLocalError(null);
    await loginWithGoogle();
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Mobile seulement : sur desktop, les formes viennent du layout (auth) */}
      <div className="relative h-40 overflow-hidden md:hidden">
        <Blobs />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center px-4">
        <div className="w-full max-w-sm space-y-8">
          <Logo />
          <div>
            <h1 className="mb-2 text-2xl font-black">Connexion</h1>
            <p className="text-sm text-gray-600">Connecte-toi pour accéder à tes favoris et playlists.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="field-label">
                E-mail
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                className="field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="password" className="field-label">
                Mot de passe
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                className="field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
              />
            </div>
            <div className="text-right">
              <a href={LOST_PASSWORD_URL} className="text-[15px] font-bold text-pink">
                Mot de passe oublié ?
              </a>
            </div>
            {(error || localError) && (
              <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 text-sm font-bold text-pink-deep">
                {error || localError}
              </p>
            )}
            <button disabled={loading} className="btn-primary w-full">
              {loading ? "Connexion…" : "Se connecter"}
            </button>
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-300" />
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="bg-white px-2 text-gray-500">Ou</span>
            </div>
          </div>
          <SocialButtons onGoogle={handleGoogleLogin} onFacebook={handleFacebookLogin} disabled={loading} />

          <Link href="/inscription" className="btn-outline w-full">
            Créer un compte
          </Link>
        </div>
      </div>
    </div>
  );
}
