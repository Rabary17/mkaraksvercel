"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Blobs, Logo } from "@/components/ui/Blobs";
import { useAuth } from "@/hooks/useAuth";
import { SocialButtons } from "@/components/auth/SocialButtons";
import { useReturnTo } from "@/hooks/useReturnTo";
import { loginHref } from "@/lib/client/login-url";

export default function RegisterPage() {
  const router = useRouter();
  const { register, loginWithGoogle, loginWithFacebook, loading, error, user, isAdmin } = useAuth();
  const { ready, suite } = useReturnTo();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (ready && user) router.replace(suite ?? (isAdmin ? "/admin" : "/"));
  }, [ready, user, suite, isAdmin, router]);

  if (user) return null;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLocalError(null);

    if (password !== password2) {
      setLocalError("Les mots de passe ne correspondent pas.");
      return;
    }

    if (password.length < 6) {
      setLocalError("Le mot de passe doit contenir au moins 6 caractères.");
      return;
    }

    await register(email, password, name);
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
            <h1 className="mb-2 text-2xl font-black">Créer un compte</h1>
            <p className="text-sm text-gray-600">Rejoins Mkaraks pour créer des playlists et garder tes favoris.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="name" className="field-label">
                Nom (optionnel)
              </label>
              <input
                id="name"
                type="text"
                autoComplete="name"
                className="field"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
              />
            </div>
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
                autoComplete="new-password"
                className="field"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
              />
            </div>
            <div>
              <label htmlFor="password2" className="field-label">
                Confirmer le mot de passe
              </label>
              <input
                id="password2"
                type="password"
                required
                autoComplete="new-password"
                className="field"
                value={password2}
                onChange={(e) => setPassword2(e.target.value)}
                disabled={loading}
              />
            </div>
            {(error || localError) && (
              <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 text-sm font-bold text-pink-deep">
                {error || localError}
              </p>
            )}
            <button disabled={loading} className="btn-primary w-full">
              {loading ? "Inscription…" : "Créer un compte"}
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

          <Link href={suite ? loginHref(suite) : "/connexion"} className="btn-outline w-full">
            J&rsquo;ai déjà un compte
          </Link>
        </div>
      </div>
    </div>
  );
}
