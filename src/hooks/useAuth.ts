"use client";

import { useEffect, useState, useCallback } from "react";
import { FirebaseError } from "firebase/app";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  GoogleAuthProvider,
  FacebookAuthProvider,
  signInWithPopup,
  fetchSignInMethodsForEmail,
  onAuthStateChanged,
  User,
} from "firebase/auth";
import { clientAuth } from "@/lib/firebase";
import { SESSION_EVENT } from "@/components/providers/UserProvider";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(clientAuth(), async (firebaseUser) => {
      setLoading(false);
      if (firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        try {
          const res = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ idToken }),
          });
          if (!res.ok) {
            // Session refusée par le serveur : on ne se déclare pas connecté (sinon la page
            // de connexion renvoie vers une page protégée qui renvoie à la connexion, sans fin).
            setError("Connexion impossible : la session n'a pas pu être créée. Réessaie.");
            setUser(null);
            await signOut(clientAuth()).catch(() => {});
            return;
          }
          const data = (await res.json().catch(() => null)) as { admin?: boolean } | null;
          setIsAdmin(data?.admin === true);
          window.dispatchEvent(new Event(SESSION_EVENT));
          setUser(firebaseUser);
        } catch (err) {
          console.error("Failed to create session:", err);
          setError("Erreur lors de la connexion.");
        }
      } else {
        setUser(null);
      }
    });

    return unsubscribe;
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setError(null);
    setLoading(true);
    try {
      await signInWithEmailAndPassword(clientAuth(), email, password);
    } catch (err) {
      const firebaseErr = err as FirebaseError;
      const errorMsg =
        firebaseErr.code === "auth/user-not-found"
          ? "Utilisateur non trouvé."
          : firebaseErr.code === "auth/wrong-password" || firebaseErr.code === "auth/invalid-credential"
          ? "Mot de passe incorrect."
          : firebaseErr.message || "Erreur lors de la connexion.";
      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  }, []);

  const register = useCallback(async (email: string, password: string, name?: string) => {
    setError(null);
    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(clientAuth(), email, password);
      if (name) {
        await updateProfile(cred.user, { displayName: name });
      }
    } catch (err) {
      const firebaseErr = err as FirebaseError;
      const errorMsg =
        firebaseErr.code === "auth/email-already-in-use"
          ? "Cet email existe déjà."
          : firebaseErr.code === "auth/weak-password"
          ? "Le mot de passe est trop faible."
          : firebaseErr.message || "Erreur lors de l'inscription.";
      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Google ou Facebook, en fenêtre surgissante (fonctionne aussi sur mobile). */
  const loginWithProvider = useCallback(async (which: "google" | "facebook") => {
    setError(null);
    setLoading(true);
    try {
      const provider = which === "google" ? new GoogleAuthProvider() : new FacebookAuthProvider();
      if (provider instanceof FacebookAuthProvider) provider.addScope("email");
      else provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(clientAuth(), provider);
    } catch (err) {
      const e = err as FirebaseError & { customData?: { email?: string } };
      if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") {
        // Fenêtre fermée par l'utilisateur : pas une erreur.
      } else if (e.code === "auth/account-exists-with-different-credential") {
        // L'e-mail du compte Facebook a déjà un compte (Google ou mot de passe) :
        // on indique la bonne méthode plutôt qu'un message technique.
        const email = e.customData?.email;
        const methods = email ? await fetchSignInMethodsForEmail(clientAuth(), email).catch(() => []) : [];
        const via = methods.includes("google.com") ? "Google" : methods.includes("password") ? "ton e-mail et ton mot de passe" : "ta méthode habituelle";
        setError(`Un compte existe déjà avec cet e-mail. Connecte-toi avec ${via}.`);
      } else if (e.code === "auth/popup-blocked") {
        setError("La fenêtre de connexion a été bloquée par le navigateur. Autorise les fenêtres surgissantes et réessaie.");
      } else if (e.code === "auth/operation-not-allowed") {
        setError(`La connexion ${which === "google" ? "Google" : "Facebook"} n'est pas encore activée.`);
      } else {
        setError(e.message || "Erreur lors de la connexion.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loginWithGoogle = useCallback(() => loginWithProvider("google"), [loginWithProvider]);
  const loginWithFacebook = useCallback(() => loginWithProvider("facebook"), [loginWithProvider]);

  const logout = useCallback(async () => {
    setError(null);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await signOut(clientAuth());
      setUser(null);
    } catch {
      setError("Erreur lors de la déconnexion.");
    }
  }, []);

  return { user, isAdmin, loading, error, login, register, loginWithGoogle, loginWithFacebook, logout };
}
