import { MkaraksLogo } from "@/components/brand/MkaraksMark";

/** Formes colorées de l'écran de connexion de la maquette. */
export function Blobs({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div className="absolute -top-[18%] -left-[22%] aspect-square w-[78%] rounded-full bg-yellow" />
      <div className="absolute top-[12%] -right-[16%] aspect-square w-[62%] rounded-full bg-pink" />
      <div className="absolute top-[38%] left-[34%] aspect-square w-[32%] rounded-full bg-teal" />
    </div>
  );
}

/** Logo Mkaraks : mascotte + mot-symbole « mkaraks. » (Fredoka). */
export function Logo({ size = "md", onDark }: { size?: "sm" | "md" | "lg"; onDark?: boolean }) {
  return <MkaraksLogo size={{ sm: 36, md: 48, lg: 60 }[size]} dark={onDark} />;
}
