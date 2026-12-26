# Versions de Mkaraks

Une version = un numéro dans `package.json` + une étiquette Git `vX.Y.Z` + un déploiement Vercel.
L'application affiche sa version dans **Réglages** (et en bas du menu du back-office), suivie du commit du build, par exemple `v1.0.0 (2e31061)`.

Numérotation : `X` refonte majeure · `Y` nouvelle fonctionnalité · `Z` correctif.
Publier : `npm run release:patch` (ou `release:minor`, `release:major`) — voir MISE-EN-PROD.md, « Versions et mises à jour ».

## 1.18.0 — 26 décembre 2026

- **Couper ou remettre un instrument est maintenant immédiat.** Avant, chaque changement refabriquait tout le mélange (10 à 30 secondes de « préparation du son… » sur les deux premiers titres traités). Désormais toutes les pistes jouent en même temps, chacune avec son volume : couper une piste met son volume à zéro, sans rien refabriquer (changement entendu en un à deux dixièmes de seconde, mesuré sur des sons d'essai). Les pistes sont préparées une fois, à l'ouverture du mode musicien puis à chaque changement de ton (indication « préparation des pistes… ») ; sur un appareil à petite mémoire (moins de 4 Go annoncés), seulement à la première coupure. Quand toutes les pistes d'origine sont remises, le lecteur revient au fichier unique et à ses versions fabriquées par ton, de meilleure qualité.
- Mode musicien : bouton **« Aucun »** dans la liste des instruments. Plus de notes à l'écran, les paroles reviennent, et la rangée « Son » reste pour couper ou remettre les pistes.
- Mode musicien : **notes tenues par défaut**. Les notes très brèves (croches, ornements) étaient mal relevées et brouillaient l'écran : les répétitions rapprochées d'une même note sont réunies en une seule note tenue, et seules celles d'au moins une seconde sont affichées. Un bouton « Afficher toutes les notes » rend le détail. La batterie n'est pas concernée. Ce tri est fait à l'affichage : il vaut aussi pour les titres déjà traités.
- **Décompte** : c'est maintenant le décompte habituel sur deux mesures, six coups (deux coups lents, un temps sur deux, puis quatre coups, un par temps), avec un son de deux baguettes frappées l'une contre l'autre à la place du clic. Il n'est jamais transposé (ajouté après la fabrication de chaque ton ; piste « clic » jamais décalée). La durée ajoutée devant la musique passe de quatre à huit temps. **Les titres déjà traités gardent l'ancien décompte tant qu'ils ne sont pas refaits.**
- Mémoire : les pistes prêtes sont gardées en 16 bits (environ 40 Mo par piste de 4 minutes, 250 Mo pour six pistes), un seul ton à la fois.
- Non vérifié : le son des baguettes et l'effet du tri des notes n'ont pas été écoutés ni vus sur une vraie chanson ; la lecture des pistes n'a pas été essayée sur téléphone.

## 1.17.0 — 25 décembre 2026

- Correctif : **le premier traitement réel sur l'ordinateur (Ravitoto, Bolo) a échoué** à l'écriture de l'instrumental, après la séparation, le calage des paroles et les accords : ffmpeg ne trouvait plus le dossier temporaire de sortie (« No such file or directory », sous Windows). Désormais ffmpeg ne lit ni n'écrit plus aucun fichier temporaire : MP3, Opus et transposition passent par ses tuyaux d'entrée et de sortie, et c'est Python qui écrit les fichiers, en recréant le dossier s'il a disparu (avec un message). La cause exacte de la disparition du dossier n'est pas établie.
- **Programme de l'ordinateur** : chaque fabrication tourne maintenant dans un programme à part, si bien qu'une mise à jour des fichiers du traitement vaut dès la demande suivante ; et quand `agent.py` lui-même est mis à jour, la fenêtre se relance toute seule, au repos. (La fenêtre déjà ouverte avec l'ancienne version doit être fermée et relancée une dernière fois.)
- Nouveau : **la fiche affiche la chanson d'origine** (complète, voix comprise) comme source de tout le reste, avec la liste des pistes fabriquées ; la case « Audio instrumental » devient « Instrumental (fabriqué, sans la voix) ».
- Nouveau : **accords de chaque piste**. Le traitement calcule les accords de chaque piste présente (guitare, clavier, basse, autres) sur la pulsation du morceau entier ; ils sont rangés avec les notes de l'instrument. Le mode musicien affiche l'accord de l'instrument choisi, transposé, à côté de celui du morceau. `chord.json` garde les accords du morceau entier (affichage au-dessus des paroles).

## 1.16.0 — 25 décembre 2026

- Changement de principe pour le mode musicien : **le lecteur reçoit les vraies pistes, une par instrument, et fait lui-même le mélange**. À la création automatique, le programme publie batterie, basse, guitare, clavier, « autres » (tout le reste : vents, cordes, synthés, et les instruments absents ou non séparés), la voix d'origine et le décompte seul, en Opus 48 kbit/s. « Autres » est calculé par différence : la somme des pistes instrumentales redonne exactement l'instrumental. Les pistes sont publiées d'un bloc (s'il en manquait une, le mélange serait faux). Les versions « sans tel instrument » de la 1.15.0 ne sont plus fabriquées.
- **Lecteur** : dans le mode musicien, une rangée « Son » permet de couper ou remettre chaque piste, plusieurs à la fois, et de remettre la voix d'origine (coupée par défaut). Le mélange se refait à la même position. **La transposition est gérée par le lecteur sur les pistes** : réponse immédiate par décalage en direct, puis remplacement par un mélange transposé où la batterie et le décompte ne bougent pas, la basse est replacée à la bonne octave et le reste est décalé ensemble (calcul dans un fil à part, quelques secondes ; « préparation du son… » s'affiche). Quand toutes les pistes sont remises, le lecteur revient au fichier unique et à ses versions par ton fabriquées, de meilleure qualité.
- **Notes** : pour guitare, clavier et autres, l'accord formé par les notes qui sonnent est nommé (majeur / mineur), à côté de l'accord du morceau.
- Mémoire : sur un appareil de 8 Go ou plus, les pistes décodées sont gardées (couper / remettre est rapide) ; sinon elles sont redécodées à chaque mélange (plus lent, mais sans risque pour un téléphone modeste).
- Limites : la transposition faite dans le navigateur (SoundTouch) est moins bonne que les versions fabriquées, surtout au-delà de 3 ou 4 demi-tons ; lead et chœurs ne sont pas encore séparés (une seule piste voix) ; les pistes ne sont pas dans les téléchargements hors ligne ; non essayé sur une vraie chanson.

## 1.15.0 — 25 décembre 2026

- Nouveau : **couper un instrument et jouer à sa place**. À la création automatique, le programme fabrique, pour chaque instrument présent (guitare, piano, basse, batterie, autres), l'instrumental **sans lui** (Opus 48 kbit/s, avec le décompte). Dans le mode musicien du lecteur, un bouton « Couper … et jouer à sa place » bascule sur cette version, à la même position ; les notes de l'instrument restent à l'écran. Ces versions existent au ton d'origine : si le ton est changé pendant qu'un instrument est coupé, le décalage se fait en direct (moins bon au-delà de 2 ou 3 demi-tons). La coupure est levée au titre suivant.
- Nouveau : option **« Tout enregistrer »** dans « Créer le karaoké automatiquement » (cochée par défaut) : la piste séparée de chaque instrument (voix, batterie, basse, guitare, piano, autres) est gardée dans le stockage, en FLAC, calée comme les fichiers publiés, et notée sur la fiche (`stems`). Environ 150 à 250 Mo par chanson. Ces pistes ne sont ni publiées ni servies par le site ; elles serviront à refaire des versions sans retraiter la chanson.
- Le rapport du back-office liste les versions sans instrument publiées et le nombre de pistes enregistrées. Remplacer l'audio d'une chanson efface ces versions de la fiche.
- Limites : guitare et piano viennent du modèle à 6 sources, il peut rester un peu de l'instrument coupé ; non essayé sur une vraie chanson. Les versions sans instrument ne sont pas dans les téléchargements hors ligne.

## 1.14.1 — 24 décembre 2026

Relecture complète des nouveautés 1.11 à 1.14 ; corrections :

- **Workflow GitHub** : l'étape qui vérifie ffmpeg pouvait échouer à tort (`grep -q` fermait le tuyau, erreur avec `pipefail`) ; le modèle à 6 sources est maintenant gardé en cache. **Recopier encore** `scripts/karaoke/karaoke.workflow.yml` vers `.github/workflows/karaoke.yml`.
- **Décompte** : il se place maintenant juste avant le premier son du morceau complet (voix comprise). Si le fichier commence par un silence, les claquements sont posés dans ce silence au lieu d'être suivis d'un blanc, et seule la durée manquante est ajoutée devant. La recherche du tempo tolère ±5 % (au lieu de ±3 %) ; le test « pulsation sûre » est plus strict (du bruit sans rythme passait pour sûr).
- **Traitement (GitHub et ordinateur)** : une coupure de réseau ou une erreur passagère du site ne fait plus échouer un traitement de 40 minutes (requêtes rejouées, envoi de l'avancement sans conséquence s'il échoue, dépôt des fichiers rejoué avec une nouvelle session). Les notes étaient envoyées avec un type de fichier « audio ».
- **Traitement sur l'ordinateur** : une demande ne peut plus être prise par deux ordinateurs ; si le programme est fermé en plein traitement, il **reprend la demande depuis le début** à son prochain lancement (trois essais au plus, puis échec expliqué). La pastille « en ligne » de la fiche se rafraîchit toute seule. Les messages d'installation sans intérêt de Basic Pitch ne s'affichent plus.
- **Lecteur** : pour un ton sans version fabriquée, le lecteur prend toujours la version la plus proche et décale le reste en direct (avant, cela dépendait du ton précédent : passer de 0 à +8 sur une chanson fabriquée jusqu'à +6 décalait l'original de +8).
- **Hors ligne** : supprimer un téléchargement supprime aussi le fichier des notes.
- **Mode musicien** : repli d'affichage pour les navigateurs sans `roundRect` (anciennes TV) ; noms des instruments en français dans le rapport du back-office.

## 1.14.0 — 24 décembre 2026

- Nouveau : **le traitement des karaokés peut se faire sur l'ordinateur de l'administrateur**, piloté depuis le back-office. Sur la fiche d'une chanson, « Créer le karaoké automatiquement » a un choix **Traitement sur : Mon ordinateur / GitHub** (réglage commun, valable pour les demandes suivantes) et indique si le programme de l'ordinateur est en ligne, occupé, ou incapable de traiter. Avec « Mon ordinateur », la demande attend le programme `scripts/karaoke/agent.py` (double-clic sur `agent.bat`), qui fait toute la chaîne : téléchargement YouTube, voix retirée, paroles calées, accords, décompte, 16 tons, notes des instruments, publication sur la fiche. Les étapes s'affichent sur la fiche comme avant.
- Ordinateur éteint : la demande attend ; un bouton l'envoie à GitHub à la place (si GitHub est configuré), un autre l'annule. Avec « Mon ordinateur », seul `KARAOKE_WORKER_TOKEN` est nécessaire : les variables GitHub ne sont plus obligatoires.
- `agent.bat` installe la première fois les outils dans `scripts/karaoke/.venv` (environ 3 Go, non versionné), puis lance le programme. Il remplace `youtube_agent.bat` (qui marche toujours, pour YouTube seul). `python agent.py --verifier` affiche ce qui manque. Une demande à la fois ; les certificats de `certifi` sont utilisés aussi pour le traitement.
- Limites : non essayé sur un vrai PC Windows ni avec le vrai bucket (l'échange avec le site a été testé en local) ; pas de reprise d'un traitement interrompu (fenêtre fermée en cours : la demande reste « en cours » puis est signalée bloquée, à relancer).
- Correctif : dans le mode musicien, le nom de la note restait affiché en passant à la batterie.
- Rattrapage : l'étiquette `v1.13.0` a été posée avec un numéro de version resté à 1.12.0 et sans son entrée ci-dessous ; c'est réparé ici.

## 1.13.0 — 24 décembre 2026

- Nouveau : **mode musicien**. Dans le lecteur, le bouton « Musicien » remplace les paroles par les notes de l'instrument choisi : une icône par instrument présent dans la chanson (voix, guitare, piano, basse, batterie, autres). Les notes défilent vers la tête de lecture avec leur nom, un clavier allume les notes jouées, et l'accord du moment est rappelé. **Tout suit le réglage du ton** (noms des notes, clavier, accord) ; la batterie, qui n'a pas de hauteur, s'affiche sur trois lignes (charleston, caisse claire, grosse caisse).
- Nouveau : **les notes de chaque instrument sont enregistrées à la création automatique du karaoké** (`scripts/karaoke/notes.py`), avec un procédé choisi selon l'instrument : voix et basse par suivi de hauteur (une note à la fois ; la basse est recoupée à chaque attaque), guitare, piano et autres par transcription polyphonique (Basic Pitch), batterie par classement des frappes. Guitare et piano sont isolés par une seconde séparation (modèle à 6 sources) ; un instrument absent de la chanson n'est ni traité ni proposé. Le fichier (quelques ko, chiffré) est aussi inclus dans les téléchargements hors ligne. Le rapport du back-office liste les instruments trouvés.
- Limites connues : notes non vérifiées à l'oreille sur de vraies chansons ; la distinction caisse claire / charleston et la séparation du piano sont les points les moins sûrs ; pas encore de correction des notes au back-office, ni de coupure d'un instrument dans le son. Les karaokés existants n'ont pas de notes tant qu'ils ne sont pas refaits. Option `--sans-notes` du programme.
- Workflow GitHub : installation de Basic Pitch (ONNX, sans TensorFlow), durée maximale portée à 90 min.

## 1.12.0 — 24 décembre 2026

- Nouveau : **décompte de batteur**. À chaque karaoké créé automatiquement, quatre claquements de baguettes (« 1, 2, 3, 4 », le premier plus aigu) sont posés devant l'instrumental, calés sur la pulsation de la chanson (tempo et phase mesurés sur les attaques des 20 premières secondes), de sorte que la musique démarre exactement un temps après le dernier claquement. Le décompte est identique dans l'instrumental d'origine et dans toutes les versions par ton. Les paroles et les accords sont reculés de sa durée (un accord « N » couvre le décompte), les lignes « à vérifier » du rapport aussi. Si la pulsation n'est pas nette (intro sans rythme, tempo libre), le rapport l'indique et les claquements précèdent simplement l'instant 0. Pour ne pas l'ajouter : option `--sans-decompte` du programme, ou la variable `KARAOKE_DECOMPTE=0` dans le workflow.
- Nouveau : **tons de −8 à +8** (16 versions, au lieu de 12 de −6 à +6). Le lecteur et le curseur de ton vont jusqu'à ±8 ; une chanson fabriquée en 1.11.0 (±6) joue +7 / +8 avec le décalage en direct appliqué sur la version +6 / −6 voisine. Poids : environ 1,5 à 2 Mo par version (≈ 25 à 30 Mo pour les 16 d'une chanson de 4 minutes) ; fabrication : environ 6 à 7 minutes de plus par chanson sur 2 cœurs.
- Correctif : **la fabrication automatique de la 1.11.0 plantait à la fin** (une variable « tonalité » était écrasée par le nom du module des tons). À corriger avant de lancer un karaoké : ne pas utiliser la 1.11.0 seule.
- Correction de texte : les fichiers par ton pèsent environ 1,5 à 2 Mo, pas 5 Mo comme annoncé.

## 1.11.0 — 24 décembre 2026

- Nouveau : **le ton se change sans abîmer le son**. Pour chaque nouveau karaoké créé automatiquement, le programme de fabrication prépare maintenant l'instrumental dans les 12 tons (−6 à +6 demi-tons, étendus à −8 … +8 en 1.12.0) avec la méthode « hybride » validée à l'écoute : la batterie n'est jamais décalée, la basse est replacée à la bonne octave, le reste est décalé avec Rubber Band. Chaque version est encodée en Opus 48 kbit/s. Au changement de ton, le lecteur joue directement la version du bon ton, à la même position, avec un fondu de 0,12 s ; l'ancien décalage en direct (SoundTouch) répond tout de suite, le temps que la version se charge (≈ 1,5 à 2 Mo, une seule fois par réglage, même si on appuie plusieurs fois sur + ou −).
- Les karaokés existants et les titres dont une version manque ou ne se charge pas (hors ligne, par exemple) continuent de fonctionner comme avant, avec le décalage en direct. Les téléchargements hors ligne contiennent toujours le seul fichier d'origine.
- Au back-office, le rapport d'un karaoké créé indique « Versions par ton : n/12 ». Une version qui échoue ne bloque pas la publication du karaoké. Remplacer l'audio d'une chanson supprime ses versions par ton (elles ne correspondraient plus).
- Le réglage automatique du ton sur la voix préfère, à justesse égale, le plus petit décalage.
- À faire côté dépôt : recopier `scripts/karaoke/karaoke.workflow.yml` vers `.github/workflows/karaoke.yml` (ffmpeg avec Rubber Band, durée maximale portée à 60 min). Option `--sans-tons` du programme pour sauter cette étape.

## 1.10.1 — 21 décembre 2026

- Correctif : **sur mobile, le mini-lecteur chevauchait la page de connexion** (et d'inscription, de mot de passe oublié, la page d'autorisation des artistes et le back-office). Il était toujours posé au-dessus de la barre d'onglets, même sur les pages qui n'en ont pas. Il se place désormais contre le bas de l'écran quand il n'y a pas de barre d'onglets, et ces pages gardent une marge en bas pour que le dernier bouton reste accessible. Sur tablette et ordinateur, le mini-lecteur n'est plus décalé de barres latérales absentes, et la carte du panneau de gauche de la connexion remonte au-dessus de lui.

## 1.10.0 — 21 décembre 2026

- Nouveau : **interrupteur de la publication automatique sur Facebook**. Sur le tableau de bord du back-office (et en haut de la section « Annonce Facebook » d'une fiche), un interrupteur active ou coupe l'annonce automatique des nouveaux karaokés, sans redéployer. Coupé, rien ne part tout seul (la publication à la main depuis la fiche reste possible) et les titres terminés pendant la pause ne sont pas annoncés après coup. Le réglage est enregistré dans Firestore (`meta/facebook`) avec la date et l'administrateur ; s'il est illisible, le site ne publie pas.
- Nouveau : **fondus du son** à la pause (sortie en 0,3 s), à la reprise et au départ de chaque titre (entrée en 0,4 s), et au passage au titre suivant, précédent ou à un autre titre choisi dans une liste. Plusieurs appuis rapprochés sur « suivant » sont cumulés ; « pause » puis « lecture » tout de suite remonte simplement le volume.
- Nouveau : bouton **Rejouer le morceau** (icône ↺) dans la mini-barre et dans le lecteur plein écran : le titre repart du début, même en pause ou terminé, et compte comme une nouvelle écoute. « Lecture » sur un titre terminé repart aussi du début.

## 1.9.0 — 21 décembre 2026

- Nouveau : **demandes d'autorisation aux artistes**. Back-office → *Autorisations* (ou le lien « Autorisation de l'artiste » sur la fiche d'un karaoké) : on cherche un artiste, on enregistre son e-mail, on choisit les titres concernés, on ajoute si on veut un mot personnel, puis un clic envoie la demande. Sans e-mail, on prépare un lien à envoyer par WhatsApp, Messenger ou SMS. L'artiste ouvre son lien personnel, voit les titres et répond « J'autorise » ou « Je refuse » (il peut changer d'avis avec le même lien) ; l'équipe reçoit un e-mail d'information. Le suivi (en attente, autorisée, refusée, historique, commentaire) est visible au back-office et le nombre de demandes en attente sur le tableau de bord. Suivi seulement : une réponse ne retire ni n'ajoute aucune chanson toute seule.

## 1.8.0 — 21 décembre 2026

- Nouveau : **statistiques d'usage**, réservées aux administrateurs. Chaque chanson a un compteur d'écoutes : un titre compte comme « chanté » après 30 secondes de lecture, une fois par personne et par demi-heure. Le back-office a un onglet *Statistiques* (écoutes par jour, chansons et artistes les plus chantés, utilisateurs qui chantent le plus, inscriptions, chanteurs actifs, méthode d'inscription, favoris et playlists, heures, appareils, pays, export CSV) et un résumé « Usage » sur le tableau de bord. La fiche d'un karaoké affiche son nombre d'écoutes.
- Amélioré : la page Confidentialité décrit ces statistiques (aucune adresse IP conservée). Voir MISE-EN-PROD.md pour le quota Firestore.

## 1.7.4 — 21 décembre 2026

- Amélioré : quand YouTube refuse le téléchargement (« confirmez que vous n'êtes pas un robot »), le message affiché sur la fiche explique que le programme ne contourne pas cette protection et renvoie vers l'onglet « Fichier audio ».

## 1.7.3 — 21 décembre 2026

- Correctif : le programme YouTube du PC (`youtube_agent.py`) échouait sous Windows avec « certificate has expired » (un vieux certificat racine du PC, alors que le site est valide). Il utilise maintenant les certificats du paquet `certifi` (ajouté à `requirements-agent.txt` et au `.bat`) ; la vérification du certificat n'est jamais désactivée. En cas de nouvel échec de ce type, le message indique quoi faire.

## 1.7.2 — 21 décembre 2026

- Nouveau : le champ « Artiste » du back-office (nouveau karaoké et fiche d'un karaoké) propose les artistes déjà en base pendant la frappe. Si le nom n'existe pas encore, un bouton « Ajouter l'artiste » le crée avec la fiche ; on ne peut plus enregistrer un nom tapé sans l'avoir choisi ou ajouté (fini les doublons par faute de frappe).
- Amélioré : quand le traitement automatique n'est pas configuré, le panneau « Créer le karaoké automatiquement » indique les variables Vercel qui manquent (noms seulement) et rappelle qu'il faut redéployer. L'étape « Nouveau karaoké » annonce que ce panneau apparaît juste après la création de la fiche.

## 1.7.1 — 21 décembre 2026

- Nouveau : le nom de l'artiste, sur chaque ligne de titre (accueil, recherche, favoris, playlists, hors ligne), est un lien vers la page de l'artiste et tous ses karaokés. Toucher le reste de la ligne lance toujours la chanson.
- Amélioré : les boutons « retour » sont de vraies flèches accompagnées du mot « Retour » (lecteur plein écran, fiche d'une chanson, playlist), au lieu d'un simple chevron.

## 1.7.0 — 21 décembre 2026

- Nouveau : pagination de toutes les listes longues : titres d'un artiste et résultats de recherche (24 par page), favoris, playlists et leur contenu, titres téléchargés, et dans le back-office les karaokés (30), les messages (15), les bulletins de vote (25) et le journal des votes (20). La page reste dans l'adresse (`?page=2`) : un lien ou un rechargement la retrouve. La liste des utilisateurs du back-office, l'accueil et les artistes l'étaient déjà.
- Nouveau : création d'un karaoké à partir d'un lien YouTube. Le back-office enregistre la demande ; le programme `scripts/karaoke/youtube_agent.py`, lancé sur le PC (YouTube bloque les serveurs), télécharge l'audio, le dépose, puis le traitement GitHub démarre seul. Une demande en attente peut être annulée depuis la fiche. Voir MISE-EN-PROD.md.

## 1.6.1 — 21 décembre 2026

- Correctif : le `lyrics.json` produit par le script de karaoké automatique a maintenant exactement la forme des fichiers déjà présents dans le stockage (par ligne `start`, `end`, `text`, `language`, `words` ; par mot `word`, `start`, `end`, `score` valant `"N/A"` ; JSON compact), au lieu d'avoir un score numérique et une ligne en plus.

## 1.6.0 — 21 décembre 2026

- Nouveau : quand un visiteur non connecté est invité à se connecter (lecteur, favoris, playlists, téléchargement, bouton « Se connecter »), il revient après connexion ou inscription à la page où il était, et non plus à l'accueil.
- Nouveau : un administrateur qui se connecte sans page d'origine arrive directement dans le tableau de bord (`/admin`).

## 1.5.2 — 21 décembre 2026

- Correctif : la page de connexion se rafraîchissait en boucle (`/connexion?suite=/admin`) quand le compte connecté n'avait pas accès au back-office, ou quand le serveur refusait de créer la session. Un compte non administrateur voit maintenant « Accès refusé » avec un bouton « Changer de compte », et une session refusée affiche une erreur au lieu de boucler.

## 1.5.1 — 21 décembre 2026

- Correctif : le formulaire de contact affichait « Message envoyé » mais jetait le message quand l'horloge du visiteur avançait de quelques dizaines de secondes sur celle du serveur (le contrôle anti-robot comparait les deux horloges).

## 1.5.0 — 20 décembre 2026

- **Karaoké automatique** : sur la fiche d'une chanson, « Créer le karaoké automatiquement ». On dépose la chanson complète, on colle les paroles (et, si on les a, les accords en JSON) ; la voix est retirée, les paroles sont calées mot à mot, les accords, la tonalité et le tempo sont détectés, puis tout est publié sur la fiche. Le traitement tourne sur GitHub Actions (une dizaine de minutes) ; l'avancement s'affiche sur la fiche. Réglages à faire une fois : MISE-EN-PROD.md, « Karaoké automatique ».
- `scripts/karaoke/` : le même traitement en ligne de commande (`karaoke.py`), sans le site.

## 1.4.1 — 20 décembre 2026

- Correctif : les pages d'artistes renvoyaient une erreur 500 depuis la 1.4.0 (lecture de l'index du catalogue refusée pendant la génération d'une page mise en cache).

## 1.4.0 — 19 décembre 2026

- Cache : les fiches sont gardées 30 jours et purgées une par une quand elles sont modifiées dans le back-office (avant : relues toutes les heures, et tout le catalogue purgé à chaque enregistrement). Les pages d'artistes ne lisent plus Firestore. Bouton « Vider le cache » sur le tableau de bord.
- Animations : chaque bouton, lien et carte réagit au survol ; les éléments de toutes les listes arrivent l'un après l'autre.

## 1.3.0 — 18 décembre 2026

- **Régler sur ma voix** (version d'essai) : dans le lecteur, « Ton » → « Régler sur ma voix ». On chante le refrain sans musique une dizaine de secondes ; le karaoké se transpose pour suivre la voix. Analyse sur l'appareil, rien n'est enregistré. Demande un karaoké avec fichier d'accords (ou une tonalité renseignée).

## 1.2.1 — 18 décembre 2026

- Annonce Facebook : le jeton de page suffit, l'identifiant de la page devient facultatif.

## 1.2.0 — 18 décembre 2026

- Pages d'erreur aux couleurs de Mkaraks (erreur d'une page, erreur 500, page introuvable) à la place du message technique.
- Mesure d'audience Google Analytics 4 après accord du visiteur ; chaque bouton est suivi avec le n° de la chanson concernée.
- Annonce Facebook automatique à la sortie d'un karaoké, avec un visuel dont le fond change selon la chanson.
- Liens Facebook et YouTube sur le site.

## 1.1.0 — 18 décembre 2026

- **Le vote de la semaine** (`/propositions`) : propositions du dimanche 18 h au lundi 8 h (10 chansons max), vote jusqu'au mardi 8 h, 5 gagnantes, sortie le vendredi 7 h. Réservé aux membres connectés.
- Back-office « Vote de la semaine » : historique des semaines, auteurs des propositions, bulletins, suivi des autorisations d'artistes, lettre de demande, journal.
- « Les 5 de la semaine » peut être programmée pour une sortie différée (vendredi 7 h).

## 1.0.0 — 18 décembre 2026

Première version en production sur mkaraks.com.

- Catalogue sur Firestore, médias chiffrés dans le bucket Google, hébergement Vercel.
- Back-office : karaokés, playlist de la semaine, utilisateurs, messages, nettoyage des paroles.
- Connexion Google, Facebook, e-mail et mot de passe.
- Lecteur : défilement fluide des paroles.
- Formulaire de contact et e-mails (Gmail API).
- Nouveau logo (mascotte), favicon, icônes d'application et animation de chargement.
- Mises à jour : l'application propose la nouvelle version au lieu de l'appliquer en pleine chanson.
