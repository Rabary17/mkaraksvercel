"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FirebaseError } from "firebase/app";
import { applyActionCode, confirmPasswordReset, verifyPasswordResetCode } from "firebase/auth";
import { Blobs, Logo } from "@/components/ui/Blobs";
import { PasswordField } from "@/components/auth/PasswordField";
import { clientAuth } from "@/lib/firebase";

/**
 * Page d'arrivée des liens envoyés par e-mail (réinitialisation du mot de passe,
 * validation de l'adresse), au design Mkaraks plutôt que la page grise de Firebase.
 * À déclarer dans Firebase → Authentication → Modèles → « Personnaliser l'URL
 * d'action » : https://mkaraks.com/compte/action
 */
type State =
  | { step: "loading" }
  | { step: "reset"; email: string }
  | { step: "done"; title: string; text: string }
  | { step: "error"; text: string };

const MESSAGES: Record<string, string> = {
  "auth/expired-action-code": "Ce lien a expiré. Demande-en un nouveau.",
  "auth/invalid-action-code": "Ce lien n'est plus valide (déjà utilisé ?). Demande-en un nouveau.",
  "auth/user-disabled": "Ce compte est suspendu.",
  "auth/weak-password": "Mot de passe trop faible : 6 caractères minimum.",
};

export default function AuthActionPage() {
  const [state, setState] = useState<State>({ step: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const mode = q.get("mode");
    const oob = q.get("oobCode") ?? "";
    setCode(oob);
    const auth = clientAuth();
    auth.languageCode = "fr";
    const fail = (e: unknown) =>
      setState({ step: "error", text: MESSAGES[(e as FirebaseError).code] ?? "Ce lien ne fonctionne pas. Demande-en un nouveau." });
    if (!oob || !mode) return setState({ step: "error", text: "Lien incomplet." });
    if (mode === "resetPassword") {
      verifyPasswordResetCode(auth, oob).then((email) => setState({ step: "reset", email }), fail);
    } else if (mode === "verifyEmail" || mode === "verifyAndChangeEmail") {
      applyActionCode(auth, oob).then(
        () => setState({ step: "done", title: "Adresse confirmée", text: "Ton adresse e-mail est validée. Bonne session de karaoké !" }),
        fail,
      );
    } else if (mode === "recoverEmail") {
      applyActionCode(auth, oob).then(
        () => setState({ step: "done", title: "Adresse restaurée", text: "Ton ancienne adresse e-mail est rétablie. Pense à changer ton mot de passe." }),
        fail,
      );
    } else {
      setState({ step: "error", text: "Action inconnue." });
    }
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    setBusy(true);
    setError(null);
    try {
      await confirmPasswordReset(clientAuth(), code, password);
      setState({ step: "done", title: "Mot de passe changé", text: "Tu peux te connecter avec ton nouveau mot de passe." });
    } catch (err) {
      setError(MESSAGES[(err as FirebaseError).code] ?? "Impossible d'enregistrer ce mot de passe. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="relative h-40 overflow-hidden md:hidden">
        <Blobs />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center px-4">
        <div className="w-full max-w-sm space-y-8">
          <Logo />
          {state.step === "loading" && <p className="text-muted">Vérification du lien…</p>}

          {state.step === "reset" && (
            <form onSubmit={submit} className="space-y-5">
              <div>
                <h1 className="mb-2 text-2xl font-black">Nouveau mot de passe</h1>
                <p className="text-sm text-gray-600">Pour le compte {state.email}.</p>
              </div>
              <PasswordField id="password" autoComplete="new-password" minLength={6} />
              {error && (
                <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 text-sm font-bold text-pink-deep">
                  {error}
                </p>
              )}
              <button disabled={busy} className="btn-primary w-full">
                {busy ? "Enregistrement…" : "Enregistrer"}
              </button>
            </form>
          )}

          {state.step === "done" && (
            <div className="anim-pop space-y-4">
              <h1 className="text-2xl font-black">{state.title}</h1>
              <p className="text-gray-600">{state.text}</p>
              <Link href="/connexion" className="btn-primary w-full">
                Se connecter
              </Link>
            </div>
          )}

          {state.step === "error" && (
            <div className="space-y-4">
              <h1 className="text-2xl font-black">Oups</h1>
              <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 text-sm font-bold text-pink-deep">
                {state.text}
              </p>
              <Link href="/mot-de-passe-oublie" className="btn-outline w-full">
                Demander un nouveau lien
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
