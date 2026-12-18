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
