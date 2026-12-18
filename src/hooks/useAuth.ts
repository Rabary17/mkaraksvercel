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
import { auth } from "@/lib/firebase";
import { SESSION_EVENT } from "@/components/providers/UserProvider";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setLoading(false);
      if (firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        try {
          await fetch("/api/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ idToken }),
          });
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
      await signInWithEmailAndPassword(auth, email, password);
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
      const cred = await createUserWithEmailAndPassword(auth, email, password);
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
      await signInWithPopup(auth, provider);
    } catch (err) {
      const e = err as FirebaseError & { customData?: { email?: string } };
      if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") {
        // Fenêtre fermée par l'utilisateur : pas une erreur.
      } else if (e.code === "auth/account-exists-with-different-credential") {
        // L'e-mail du compte Facebook a déjà un compte (Google ou mot de passe) :
        // on indique la bonne méthode plutôt qu'un message technique.
        const email = e.customData?.email;
        const methods = email ? await fetchSignInMethodsForEmail(auth, email).catch(() => []) : [];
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
      await signOut(auth);
      setUser(null);
    } catch {
      setError("Erreur lors de la déconnexion.");
    }
  }, []);

  return { user, loading, error, login, register, loginWithGoogle, loginWithFacebook, logout };
}
