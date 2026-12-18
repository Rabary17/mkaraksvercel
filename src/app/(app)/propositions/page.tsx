import type { Metadata } from "next";
import { ContestView } from "@/components/contest/ContestView";

export const metadata: Metadata = {
  title: "Le vote de la semaine",
  description: "Propose une chanson, vote, et retrouve chaque vendredi les 5 karaokés choisis par la communauté Mkaraks.",
  alternates: { canonical: "/propositions" },
};

export default function ContestPage() {
  return <ContestView />;
}
