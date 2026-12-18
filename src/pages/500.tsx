import Head from "next/head";
import { PlainError } from "@/components/ui/PlainError";

/**
 * Page 500 servie quand une page mise en cache (chanson, artiste, accueil) ne peut pas être générée,
 * par exemple si la base de données ne répond pas. Remplace le « Application error » par défaut.
 */
export default function Error500() {
  return (
    <>
      <Head>
        <title>Oups – Mkaraks</title>
        <meta name="robots" content="noindex" />
        <style>{"body{margin:0}"}</style>
      </Head>
      <PlainError />
    </>
  );
}
