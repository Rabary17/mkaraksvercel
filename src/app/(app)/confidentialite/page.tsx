import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Confidentialité",
  description: "Quelles données Mkaraks conserve, pourquoi, et comment les supprimer.",
  alternates: { canonical: "/confidentialite" },
};

const MAJ = "21 décembre 2026";

function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="space-y-3 scroll-mt-24">
      <h2 className="h-section">{title}</h2>
      <div className="space-y-3 text-[17px] leading-relaxed text-ink/85">{children}</div>
    </section>
  );
}

/** Politique de confidentialité, exigée aussi par Google et Meta pour la connexion. */
export default function ConfidentialitePage() {
  return (
    <article className="mx-auto max-w-3xl space-y-10">
      <header className="space-y-3">
        <p className="text-sm font-extrabold tracking-widest text-pink">CONFIDENTIALITÉ</p>
        <h1 className="h-display text-4xl md:text-5xl">Tes données sur Mkaraks</h1>
        <p className="text-muted">Dernière mise à jour : {MAJ}</p>
      </header>

      <Section title="Ce que nous conservons">
        <p>Mkaraks ne garde que le strict nécessaire au fonctionnement de ton compte :</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>ton nom, ton adresse e-mail et ta photo de profil, transmis par Google ou Facebook quand tu te connectes (ou saisis à l’inscription par e-mail) ;</li>
          <li>tes favoris, tes playlists et tes réglages du lecteur ;</li>
          <li>la date de création du compte et de ta dernière connexion ;</li>
          <li>l’historique des chansons que tu chantes (titre, date et heure, type d’appareil, pays) ;</li>
          <li>les messages que tu nous envoies par le formulaire de contact.</li>
        </ul>
        <p>Nous ne lisons pas ta liste d’amis, tes publications ni aucune autre donnée de ton compte Google ou Facebook, et nous ne publions jamais rien en ton nom.</p>
      </Section>

      <Section title="Pourquoi">
        <p>
          Pour te reconnaître d’un appareil à l’autre, retrouver tes favoris et playlists, débloquer l’écoute des karaokés et répondre à tes messages. Tes
          données ne sont ni vendues, ni louées, ni utilisées pour de la publicité.
        </p>
      </Section>

      <Section title="Où elles sont stockées">
        <p>
          Comptes et données de bibliothèque : Google Firebase (Authentication et Firestore). Fichiers audio : Google Cloud Storage, chiffrés. Site : Vercel.
          Les chansons téléchargées pour l’écoute hors ligne restent sur ton appareil.
        </p>
      </Section>

      <Section title="Cookies">
        <p>
          Un seul cookie technique, nécessaire à la connexion (session de 7 jours). Tes préférences d’affichage sont gardées dans le stockage local de ton
          navigateur. Aucun cookie publicitaire. Les cookies de mesure d’audience ne sont déposés que si tu les acceptes (voir ci-dessous).
        </p>
      </Section>

      <Section title="Micro" id="micro">
        <p>
          La fonction « Régler sur ma voix » écoute ton micro pendant quelques secondes pour reconnaître les notes que tu chantes.
          L’analyse se fait entièrement sur ton appareil : ta voix n’est ni enregistrée ni envoyée. Le micro est coupé dès la fin
          de l’écoute, et rien ne se passe tant que tu n’as pas appuyé sur « Commencer ».
        </p>
      </Section>

      <Section title="Statistiques d’usage" id="statistiques">
        <p>
          Quand tu chantes un titre pendant plus de 30 secondes, Mkaraks l’enregistre : quelle chanson, à quel moment, depuis quel type d’appareil
          (mobile, tablette ou ordinateur) et depuis quel pays (indiqué par notre hébergeur). Ton adresse IP n’est pas conservée. Ces données servent à
          compter les écoutes de chaque chanson et à comprendre comment le site est utilisé pour l’améliorer ; elles ne sont consultables que par
          l’équipe de Mkaraks et ne sont ni vendues ni cédées. Elles sont supprimées avec ton compte.
        </p>
      </Section>

      <Section title="Mesure d’audience" id="audience">
        <p>
          Si tu l’acceptes, nous utilisons Google Analytics pour compter les visites et savoir quelles chansons sont les plus
          chantées : pages vues, boutons utilisés et numéro de la chanson concernée. Rien n’est envoyé à Google tant que tu n’as pas
          accepté, et tu peux changer d’avis à tout moment dans les Réglages.
        </p>
      </Section>

      <Section title="Supprimer ton compte et tes données" id="suppression">
        <p>Tu peux demander à tout moment la suppression de ton compte et de toutes les données associées :</p>
        <ol className="list-decimal space-y-1 pl-6">
          <li>
            Ouvre la page <Link href="/contact" className="font-bold text-pink underline">Contact</Link>.
          </li>
          <li>Choisis le sujet « Mon compte » et écris « Supprimer mon compte », avec l’adresse e-mail de ton compte.</li>
          <li>Nous supprimons ton compte, tes favoris, tes playlists, ton historique d’écoutes et tes messages sous 30 jours, et te le confirmons par e-mail.</li>
        </ol>
        <p>
          Si tu t’es connecté avec Facebook, tu peux aussi retirer l’accès de Mkaraks dans Facebook : Paramètres → Applications et sites web. Pour Google :
          myaccount.google.com → Sécurité → Applications tierces.
        </p>
      </Section>

      <Section title="Tes droits">
        <p>
          Tu peux demander l’accès à tes données, leur correction ou leur suppression, et t’opposer à leur traitement, via la page{" "}
          <Link href="/contact" className="font-bold text-pink underline">Contact</Link>.
        </p>
      </Section>
    </article>
  );
}
