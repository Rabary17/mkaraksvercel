import { MkaraksLoader } from "@/components/brand/MkaraksLoader";

/** Chargement d'une page : la mascotte qui chante dans son anneau. */
export function Loader({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="flex justify-center py-16">
      <MkaraksLoader variant="ring" size={132} label={label} />
    </div>
  );
}
