"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loginHref } from "@/lib/client/login-url";

/** Lien « Se connecter » qui mémorise la page en cours pour y revenir après connexion. */
export function LoginLink({ className, children, onClick, "aria-label": ariaLabel }: { className?: string; children: React.ReactNode; onClick?: () => void; "aria-label"?: string }) {
  const router = useRouter();
  return (
    <Link
      href="/connexion"
      className={className}
      aria-label={ariaLabel}
      onClick={(e) => {
        onClick?.();
        e.preventDefault();
        router.push(loginHref());
      }}
    >
      {children}
    </Link>
  );
}
