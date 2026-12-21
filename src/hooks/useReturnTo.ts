"use client";
import { useEffect, useState } from "react";
import { safeReturnPath } from "@/lib/client/login-url";

/**
 * Lit ?suite= (page à retrouver après connexion) et ?acces=refuse (le serveur vient de
 * refuser le back-office à ce compte : on ne redirige pas, sinon boucle).
 */
export function useReturnTo() {
  const [state, setState] = useState<{ ready: boolean; suite: string | null; refuse: boolean }>({ ready: false, suite: null, refuse: false });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setState({ ready: true, suite: safeReturnPath(params.get("suite")), refuse: params.get("acces") === "refuse" });
  }, []);
  return state;
}
