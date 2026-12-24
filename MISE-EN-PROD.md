# Mise en prod de Mkaraks sur mkaraks.com

Ordre conseillé. Les étapes marquées ⚠️ touchent la prod ou des données : à faire dans cet ordre.

## 1. Variables Vercel (projet `mkaraksvercel`)
Ajouter (voir `.env.example`) :
- `ADMIN_EMAILS=andrianina.rabarivelo@gmail.com`
- `GCS_SOURCE_PREFIX=file/`
- **Firebase en offre Blaze** (paiement à l'usage, quelques centimes/mois) : l'offre gratuite plafonne à 20 000 écritures
  et 50 000 lectures par jour, ce que l'import seul consomme presque entièrement.
- Écriture dans le bucket : ✅ fait le 18/12 — le compte Firebase Admin
  (`firebase-adminsdk-fbsvc@mkaraks-d55b8`) a le rôle **Administrateur des objets Storage** sur `mkaraksbucket`.
  `GCS_WRITER_*` reste vide.
- Variables en **Preview** : ✅ fait le 18/12 (toutes les variables de Production sont aussi en Preview).
- E-mail du formulaire de contact : **API Gmail au nom de mkaraks.com@gmail.com** (choisi le 18/12) :
  1. Google Cloud, projet `mkaraks-d55b8` : API Gmail activée, client OAuth « Web » « Mkaraks e-mails » avec les URI
     de redirection `https://mkaraks.com/api/admin/gmail/callback` (et celle de la preview).
  2. Vercel : `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` (à coller par toi), `GMAIL_SENDER=mkaraks.com@gmail.com`.
  3. `/admin/messages` → « Connecter mkaraks.com@gmail.com » → choisir ce compte → Autoriser. Puis « E-mail de test ».
- Autres options possibles (non utilisées) :
  - **Resend** : `RESEND_API_KEY`, `MAIL_FROM=Mkaraks <contact@mkaraks.com>` (domaine vérifié chez Resend : 3 enregistrements DNS) ;
  - **Gmail** : `GMAIL_USER=andrianina.rabarivelo@gmail.com`, `GMAIL_APP_PASSWORD` (myaccount.google.com/apppasswords, validation en 2 étapes requise).
- `WP_URL=https://dev.mkaraks.com` (seulement le temps de l'import).
- `WP_HEADLESS_SECRET` n'est plus utilisé.

## 2. Bucket GCS (Cloud Shell, facultatif)
Le dépôt depuis le backoffice passe par une session d'upload ouverte par le serveur : **aucune règle CORS n'est
nécessaire**. La règle ci-dessous rend seulement la fin d'upload plus « propre » côté navigateur.
```bash
gsutil cors set gcs-cors.json gs://mkaraksbucket
# Vérifier que tout est chiffré
gsutil ls "gs://mkaraksbucket/enc/**" | wc -l
gsutil ls "gs://mkaraksbucket/file/**" | wc -l
```

## 3. Firebase Console
- **Authentication → Sign-in method** : Google ✅ (déjà), activer **Facebook** avec l'App ID et l'App Secret Meta.
- **Authentication → Settings → Authorized domains** : ajouter `mkaraks.com`, `www.mkaraks.com` et l'adresse de la
  preview de branche (`mkaraksvercel-git-feat-backoffice-prod-….vercel.app`, affichée par Vercel) pour pouvoir se
  connecter au backoffice de la preview.
- **Firestore → Règles** : publier `firestore.rules` (tout accès client refusé ; le site passe par le SDK Admin).

## 4. Meta for Developers (connexion Facebook)
1. developers.facebook.com → Créer une app → cas d'usage « Authentifier et demander des données aux utilisateurs avec Facebook Login ».
2. Paramètres → Général : domaine `mkaraks.com`, URL de politique de confidentialité, catégorie.
3. Facebook Login → Paramètres → **URI de redirection OAuth valides** : l'URL donnée par Firebase
   (`https://mkaraks-d55b8.firebaseapp.com/__/auth/handler`).
4. Copier App ID + App Secret dans Firebase (étape 3), puis passer l'app Meta en mode **Live**.

## 5. Importer le catalogue AVANT de fusionner ⚠️
Le nouveau code lit Firestore : fusionné dans `main` avant l'import, le site afficherait un catalogue vide.
1. Pousser la branche `feat/backoffice-prod` : Vercel crée une **preview** (mêmes variables, même Firestore).
2. Sur la preview, se connecter avec Google (compte admin) → `/admin/import` → **Lancer l'import** (5-10 min, onglet ouvert).
   Les paroles sont nettoyées au passage (Ref, Couplet, x2, serasera…). `/admin/paroles` permet de repasser le nettoyage.
3. Vérifier sur la preview : accueil, une page chanson, une page artiste, la recherche, un karaoké qui se lance,
   le formulaire de contact, l'ajout d'un karaoké de test dans `/admin/karaokes/nouveau`.
4. Programmer « Les 5 de la semaine » dans `/admin/semaine`.
5. Fusionner dans `main`.

## 6. Domaine ⚠️
1. Vercel → Settings → Domains : ajouter `mkaraks.com` (+ `www.mkaraks.com` redirigé vers `mkaraks.com`).
2. Chez le registrar : `A @ 76.76.21.21` et `CNAME www cname.vercel-dns.com` (valeurs exactes affichées par Vercel).
3. `NEXT_PUBLIC_SITE_URL=https://mkaraks.com` (déjà) : l'indexation s'ouvre d'elle-même sur ce domaine.
4. Search Console : soumettre `https://mkaraks.com/sitemap.xml`.

## 6 bis. Nom affiché dans la fenêtre Google (« mkaraks.com » au lieu de « mkaraks-d55b8.firebaseapp.com »)
Une fois `mkaraks.com` servi par Vercel :
1. Google Cloud (projet `mkaraks-d55b8`) → API et services → Identifiants → client OAuth « Web client (auto created by Google Service) »
   → URI de redirection autorisés : ajouter `https://mkaraks.com/__/auth/handler`.
2. Vercel : `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=mkaraks.com`, puis redéployer (le code relaie déjà `/__/auth/*`).
3. Facultatif : Google Auth Platform → Branding → nom « Mkaraks », logo, pages d'accueil / confidentialité sur mkaraks.com,
   puis « Vérifier le branding » : le nom et le logo n'apparaissent qu'après validation par Google.

## 6 ter. E-mails de compte (mot de passe oublié, validation) au design Mkaraks
Firebase → Authentication → Modèles :
- Langue du modèle : **français** ; nom de l'expéditeur : **Mkaraks** ; adresse de réponse : la tienne.
- « Personnaliser l'URL d'action » : `https://mkaraks.com/compte/action` (page du site, au design Mkaraks,
  qui gère la réinitialisation et la validation d'adresse).
- Facultatif : « Personnaliser le domaine » pour envoyer depuis `noreply@mkaraks.com` (enregistrements DNS).

## 7. Après la bascule ⚠️
- Retirer l'accès public (`allUsers`) du bucket : sinon les originaux `file/` restent téléchargeables en clair.
  ```bash
  gsutil iam ch -d allUsers:objectViewer gs://mkaraksbucket
  ```
- Supprimer `WP_URL` de Vercel et éteindre WordPress quand tout est vérifié.

## Versions et mises à jour

- La version vit dans `package.json` ; l'historique est dans `CHANGELOG.md`. Elle s'affiche dans Réglages et dans le back-office, avec le commit du build.
- Publier une version, depuis `main` avec tout committé :
  1. ajouter l'entrée dans `CHANGELOG.md` et la committer ;
  2. `npm run release:patch` (correctif), `release:minor` (fonctionnalité) ou `release:major` : le numéro monte, l'étiquette `vX.Y.Z` est créée, le tout est poussé et Vercel déploie.
- Côté utilisateur : à chaque déploiement, l'application (installée ou dans le navigateur) détecte la nouvelle version à l'ouverture, au retour au premier plan, au retour du réseau et toutes les 30 minutes. Elle affiche « Nouvelle version disponible » ; rien ne change avant « Mettre à jour » (ou la fermeture complète de l'app). Les titres téléchargés sont conservés.
- `GET /api/version` renvoie la version en ligne (`version`, `build`, `builtAt`).

## Statistiques (onglet admin)

- **Où** : back-office → *Statistiques* (résumé « Usage » sur le tableau de bord). Réservé aux administrateurs ; résultats mis en cache 5 minutes.
- **Ce qui est compté** : un titre est « chanté » après **30 secondes de lecture réelle** (la pause ne compte pas), une fois par personne, par chanson et par demi-heure. Seuls les comptes connectés comptent (il faut être connecté pour chanter).
- **Ce qui est stocké** (Firestore) : `plays/` (une écoute : utilisateur, chanson, artiste, heure, appareil, pays), `songStats/<id>` (compteur de la chanson), `statsDaily/<jour>` (agrégats du jour), `users/<uid>.stats` (écoutes de l'utilisateur). Pas d'adresse IP. Mentionné dans la page Confidentialité.
- **Quota Firestore (plan Spark)** : chaque écoute coûte 4 écritures + 1 lecture ; l'affichage de la page Statistiques coûte environ 150 lectures (une fois par tranche de 5 minutes). Le plan gratuit permet 20 000 écritures par jour, soit environ **5 000 écoutes par jour** : passer en Blaze avant d'en approcher.
- **Suppression d'un compte** : supprimer aussi ses écoutes (`plays` où `uid` = le compte). Les compteurs agrégés restent (ils ne sont pas nominatifs).
- Les jours sont comptés en **UTC** ; les heures sont converties à l'heure de l'appareil de l'administrateur.

## Autorisations des artistes

- **Où** : back-office → *Autorisations*. On cherche l'artiste, on enregistre son e-mail, on coche les titres, on envoie. Rien ne part sans clic sur « Envoyer la demande par e-mail » (une confirmation est demandée) ; « Préparer un lien à partager » ne contacte personne.
- **E-mail** : utilise le même service que le formulaire de contact (Gmail à connecter dans *Messages*, sinon Resend/SMTP). Tant qu'aucun service n'est configuré, l'envoi échoue avec un message clair et rien n'est marqué comme demandé ; le lien à copier reste utilisable. Les réponses de l'artiste à l'e-mail arrivent sur l'adresse de contact (`CONTACT_TO`).
- **Page de réponse** : `/autorisation/<artiste>/<jeton>`, jamais indexée ; le jeton est un secret de 192 bits propre à l'artiste (le renvoyer réutilise le même lien). Pour qu'il ne serve plus, supprimer le document de l'artiste dans la collection Firestore `artistAuth`.
- **Effet de la réponse** : suivi seulement. Une réponse met à jour le statut et prévient l'équipe par e-mail ; aucun karaoké n'est retiré ou publié automatiquement.
- **Données** : collection `artistAuth/<slug>` (e-mail de l'artiste, titres concernés, statut, réponse, historique).
- **Rappel** : cette fonction recueille un accord, elle ne remplace pas un contrat. En cas de doute sur les droits (auteur, compositeur, producteur de l'enregistrement original), demander conseil à un juriste.

## Le vote de la semaine

Heures de Madagascar ; réglables dans `src/lib/contest-rules.ts` (`CONTEST`).

| Quand | Quoi |
| --- | --- |
| dimanche 18:00 → lundi 08:00 | Propositions : 1 par membre, 10 chansons max, la liste ferme dès la 10ᵉ |
| lundi 08:00 → mardi 08:00 | Vote : 3 voix par membre, une par chanson, modifiables |
| mardi 08:00 | Les 5 plus votées sont retenues (à égalité : la première proposée) |
| mardi → vendredi | Demande d'autorisation à l'artiste, puis production |
| vendredi 07:00 | Sortie |

Chaque semaine, dans `/admin/propositions` :
1. pendant les propositions, retirer au besoin une proposition déplacée (elle reste dans l'historique, avec le motif) ;
2. mardi matin, pour chaque chanson retenue : « Copier la lettre de demande », l'envoyer à l'artiste, passer le statut à « demandée », puis « accordée » ou « refusée » à sa réponse. Un refus fait monter la chanson suivante du classement ;
3. une fois le karaoké ajouté dans `/admin/karaokes`, l'associer à la chanson retenue ;
4. « Programmer la sortie du vendredi » : les karaokés associés deviennent « Vos 5 de la semaine » sur l'accueil à partir du vendredi 7 h.

Attention : un karaoké ajouté dans `/admin/karaokes` est visible tout de suite dans le catalogue ; seule la mise en avant sur l'accueil attend le vendredi 7 h.

Données : `contests/{2026-W52}` (propositions, compteurs, autorisations, journal) et `contests/{2026-W52}/votes/{uid}` (un bulletin par votant). Rien n'est supprimé. Aucune tâche planifiée : la phase se déduit de l'heure du serveur.

## Mesure d'audience, Search Console, réseaux sociaux

Variables Vercel (toutes facultatives ; sans elles la fonction correspondante reste simplement éteinte) :

| Variable | Rôle |
| --- | --- |
| `NEXT_PUBLIC_GA_ID` | Identifiant de mesure GA4 (`G-…`). Le script Google n'est chargé qu'après accord du visiteur (bandeau). |
| `GOOGLE_SITE_VERIFICATION` | Code de la balise HTML Search Console, si la vérification DNS n'est pas utilisée. |
| `NEXT_PUBLIC_FACEBOOK_URL`, `NEXT_PUBLIC_YOUTUBE_URL` | Liens affichés sur l'accueil et dans Réglages. |
| `FACEBOOK_PAGE_TOKEN` | Publication automatique sur la page Facebook. Jeton de PAGE longue durée avec le droit `pages_manage_posts` ; il désigne déjà la page (`FACEBOOK_PAGE_ID` est facultatif). |

Évènements GA4 : `song_play`, `song_download`, `song_favorite`, `song_unfavorite`, `song_add_to_playlist`, `artist_favorite`, `contest_propose`, `contest_vote`, et `ui_click` pour chaque bouton ou lien. Les évènements liés à une chanson portent `content_type = song`, `content_id` / `song_id` (n° de la chanson), `song_title`, `song_artist`. Pour les voir dans les rapports GA4, déclarer `song_id`, `song_title`, `song_artist` et `label` comme dimensions personnalisées (portée évènement).

Annonce Facebook : elle part une seule fois, quand le karaoké a son audio ET ses paroles synchronisées. Le visuel est `/api/visuel/{n°}` (fond différent selon la chanson). La fiche du karaoké dans le back-office montre le visuel, le texte, l'état, et permet de publier à la main.

**Couper la publication automatique** : interrupteur « Publication automatique sur Facebook » en haut du tableau de bord (et sur chaque fiche de karaoké). Il s'applique tout de suite, sans redéploiement ; réglage enregistré dans Firestore (`meta/facebook`, champ `autopost`, actif tant qu'il n'a jamais été touché). Coupé, la publication à la main reste possible, et les karaokés terminés pendant la pause ne sont pas annoncés après coup (les publier à la main si besoin). Si le réglage ne peut pas être lu, le site ne publie pas.

## Régler sur ma voix (version d'essai)

Lecteur → « Ton » → « Régler sur ma voix ». La musique se met en pause, la personne chante le refrain à sa façon (12 s au plus), et le karaoké est transposé de −6 à +5 demi-tons pour la suivre.

- Fonctionnement : `src/lib/voice/pitch.ts` lit la note chantée (méthode de McLeod) ; `src/lib/voice/analysis.ts` compare les notes chantées à la gamme et aux accords du karaoké et classe les décalages possibles. La première proposition est appliquée ; « Autre proposition » donne les deux suivantes, car deux tonalités voisines (à une quinte) se ressemblent quand la mélodie n'utilise que cinq notes.
- Il faut le fichier d'accords du karaoké (ou la tonalité de la fiche). Sans cela, seule la tessiture chantée est affichée.
- Le micro est ouvert sans réduction de bruit ni annulation d'écho, et coupé à la fin de l'écoute. Rien n'est enregistré ni envoyé.
- Évènements GA4 : `voice_tune_start`, `voice_tune_result` (ok, reason, shift), `voice_tune_apply` (shift, choice).
- Pas encore fait : adaptation de la vitesse, justesse en direct, mémorisation du réglage par chanson.

## Cache

| Donnée | Où | Durée | Purge |
| --- | --- | --- | --- |
| Fiche d'une chanson (paroles, médias) | cache de données Vercel | 30 jours | à chaque enregistrement de cette fiche dans le back-office |
| Listes (karaokés jouables, compteurs, playlist de la semaine) | cache de données Vercel | 30 jours (1 h pour la playlist) | à chaque enregistrement d'un karaoké |
| Artistes, titres d'un artiste, recherche, sitemap | index du catalogue (un fichier du bucket, en mémoire 1 h) | — | mis à jour à chaque enregistrement |
| Pages HTML | CDN Vercel | 1 h (accueil, artistes), 24 h (chansons) | en même temps que leurs données |
| Fiche du membre connecté | cache de données | 1 h | à chaque connexion |
| Recherche (`/api/search`) | CDN | 1 h | — |
| Fichiers du site, polices, icônes | CDN + navigateur | 1 an (noms uniques) | à chaque déploiement |
| Audio et paroles d'un karaoké | navigateur | 1 an | — |
| Application hors ligne | service worker | jusqu'à la mise à jour proposée | — |

Coût Firestore : une page de chanson = 1 lecture la première fois, puis 0 pendant 30 jours ; une page d'artiste, la recherche et le sitemap = 0. Après une modification faite hors du back-office (console Firebase), utiliser « Vider le cache » sur le tableau de bord.

## Animations

Dans `src/app/globals.css` : tout lien, bouton ou carte se soulève au survol (souris seulement) et s'enfonce au clic ; les éléments de chaque liste (`ul`, `ol`, ou tout conteneur avec la classe `list-in`) arrivent en cascade. Pour une liste qui se rafraîchit pendant la frappe, ajouter la classe `no-list-anim`. Tout est coupé si l'appareil demande moins d'animations.

## Karaoké automatique

Sur la fiche d'une chanson, « Créer le karaoké automatiquement » envoie la chanson complète dans le bucket, puis demande à GitHub Actions (workflow `karaoke.yml`) de faire le traitement avec `scripts/karaoke/`. Le programme renvoie l'instrumental (précédé d'un décompte de batteur), ses 16 versions dans les autres tons (−8 … +8), les paroles synchronisées, les accords et les notes de chaque instrument (mode musicien) ; le site les convertit, les chiffre et les rattache à la fiche, comme un dépôt fait à la main.

Réglages, une seule fois :

**Traitement sur l'ordinateur (depuis la 1.14.0).** Sur la fiche, choisir « Traitement sur : Mon ordinateur ». Sur le PC : mettre `KARAOKE_WORKER_TOKEN=…` dans `scripts/karaoke/.agent.env`, installer ffmpeg (`winget install Gyan.FFmpeg`), puis double-cliquer sur `scripts/karaoke/agent.bat` et laisser la fenêtre ouverte. La fiche indique si le programme est en ligne. Dans ce mode, GitHub n'est pas nécessaire ; les étapes ci-dessous ne concernent que le traitement sur GitHub.

0. Copier `scripts/karaoke/karaoke.workflow.yml` vers `.github/workflows/karaoke.yml` (dossier à créer), puis committer et pousser sur `main` : GitHub ne lance que les workflows présents sur la branche principale. **À refaire à chaque évolution de ce fichier** (depuis la 1.11.0 il installe ffmpeg avec Rubber Band pour les versions par ton).
1. Choisir un secret d'au moins 24 caractères aléatoires (par exemple avec `openssl rand -hex 24`).
2. GitHub → dépôt → Settings → Secrets and variables → Actions → New repository secret : `KARAOKE_WORKER_TOKEN` = ce secret.
3. GitHub → Settings (du compte) → Developer settings → Fine-grained tokens : un jeton limité au dépôt, avec le droit « Contents : Read and write ».
4. Vercel → Environment Variables (Production) : `KARAOKE_WORKER_TOKEN` (le même secret), `GITHUB_DISPATCH_TOKEN` (le jeton de l'étape 3), `GITHUB_REPO` = `Rabary17/mkaraksvercel`. Puis redéployer.

Durée : 8 à 12 minutes par chanson, dont environ 5 de calcul (le premier lancement télécharge 1,3 Go de modèles, gardés en cache ensuite). Dépôt privé : GitHub offre 2 000 minutes par mois, soit environ 200 chansons.

En cas d'échec, le message s'affiche sur la fiche ; le détail est dans l'onglet Actions du dépôt. Une demande peut être relancée depuis cet onglet (« Run workflow ») avec son identifiant.

### Depuis un lien YouTube

Dans « Créer le karaoké automatiquement », l'onglet **Lien YouTube** enregistre une demande (lien + paroles). YouTube refuse les téléchargements faits depuis un serveur : l'audio est donc récupéré par un petit programme lancé **sur ton PC**, qui le dépose sur le site ; le traitement part ensuite tout seul sur GitHub, comme pour un fichier.

Une seule fois, sur ton PC (Python 3 installé) :

1. Dans le dossier du projet, créer le fichier `scripts/karaoke/.agent.env` (ignoré par Git) contenant une ligne : `KARAOKE_WORKER_TOKEN=` suivie du même secret que sur Vercel et GitHub. `SITE_URL=https://mkaraks.com` est la valeur par défaut.
2. Installer yt-dlp et certifi : `pip install -U yt-dlp certifi` (certifi évite l'erreur « certificate has expired » sous Windows) (ou double-cliquer `scripts/karaoke/youtube_agent.bat`, qui le met à jour à chaque lancement).

À chaque chanson : après avoir envoyé la demande depuis la fiche, lancer `python scripts/karaoke/youtube_agent.py --once` (ou le `.bat`, qui reste ouvert et vérifie toutes les 20 secondes). Le programme prend la demande, télécharge l'audio (20 minutes maximum, pas de playlist), l'envoie et affiche le résultat ; la fiche suit l'avancement.

Si YouTube redemande une vérification pour une vidéo, la demande échoue avec un message clair (sur la fiche) et il faut déposer le fichier audio à la main : le programme ne contourne aucune protection. N'utiliser que des chansons dont on a le droit de se servir.
