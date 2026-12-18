"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Blobs, Logo } from "@/components/ui/Blobs";
import { useAuth } from "@/hooks/useAuth";
import { SocialButtons } from "@/components/auth/SocialButtons";

const LOST_PASSWORD_URL = process.env.NEXT_PUBLIC_LOST_PASSWORD_URL || "/mot-de-passe-oublie";

export default function LoginPage() {
  const router = useRouter();
  const { login, loginWithGoogle, loginWithFacebook, loading, error, user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  if (user) {
    // ?suite=/admin : retour à la page demandée (chemins internes uniquement).
    const suite = new URLSearchParams(window.location.search).get("suite");
    router.push(suite && suite.startsWith("/") && !suite.startsWith("//") ? suite : "/");
    return null;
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
