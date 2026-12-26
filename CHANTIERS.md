# Chantiers Mkaraks

Registre des grands chantiers. À mettre à jour à la fin de chaque travail.
**Règle : à chaque fin de travaux, rappeler l'état du chantier TV (chantier C).**

Dernière mise à jour : 24 décembre 2026 (version 1.17.0).

## Déjà livré (voir CHANGELOG.md pour le détail)

Catalogue Firestore, back-office, connexion Facebook et Google, lecteur et PWA, formulaire de contact, jeu de vote, playlist hebdomadaire, création automatique de karaokés (GitHub Actions + programme YouTube sur PC), pagination, statistiques d'usage (1.8.0), demandes d'autorisation aux artistes (1.9.0), interrupteur Facebook, fondus du son et bouton rejouer (1.10.0).

## A. Qualité du ton et pistes séparées (EN COURS — phases 0, 1 et 2 en partie livrées)

Problème : au-dessus de ±3 demi-tons, le moteur actuel (SoundTouch) dégrade le son, surtout batterie et attaques.
Principe : garder les pistes séparées au lieu de les additionner, transposer chaque piste avec la bonne méthode, et rendre le résultat côté serveur.

Décisions prises (21 décembre 2026) :
- On part de la **qualité**, pas de la quantité : compression au maximum **sans perte audible** (le banc d'essai compare MP3, AAC et Opus à l'écoute).
- **Le catalogue sera refait entièrement** une fois le processus validé : aucune conversion de l'ancien catalogue (instrumentaux seuls) n'est prévue.
- **Compression des pistes : Opus à 48 kbps par piste** (choix du 23 décembre, après un premier essai sur une chanson). Quatre pistes pèsent alors ≈ 5,5 Mo pour 4 minutes, soit le poids d'un seul fichier MP3 192 actuel. À valider : écoute de la somme des pistes et d'une piste seule (voix lead en solo), lecture d'Opus sur iPhone/Safari. Le débit reste réglable par type de piste, les pistes d'origine sans perte sont conservées en privé (pour réencoder sans refaire la séparation), et une piste absente n'est pas stockée.
- Les **notes de la voix** serviront aux **concours** : chaque note chantée par l'utilisateur sera comparée à celle de l'original pour donner une note.

Phases :
- Phase 0 — **Banc d'essai** (`scripts/karaoke/bench/`, mode d'emploi dans son README) : 3 à 5 chansons complètes de styles différents ; comparer les modèles de séparation, le ton (moteur actuel / Rubber Band / batterie fixe + basse replacée), les notes, la compression ; mesurer temps de calcul et coût ; vérifier les droits. Critère de passage : écoute à l'aveugle nettement meilleure à +4 et +6. **Kit livré, à lancer sur de vraies chansons.**
  - **Essai 1 (23 déc. 2026, une chanson sans batterie ni basse marquées, une seule oreille)** — test à l'aveugle du ton : Rubber Band 3,2 · moteur actuel 2,4 · hybride 1,8 (sur 5). Rubber Band meilleur à −6, −4 et +6 ; moteur actuel meilleur à +4 ; hybride meilleur à +8 seulement. Le moteur actuel est donc battu dans 4 cas sur 5, mais l'hybride n'est pas validé : cette chanson n'a presque pas de batterie, elle ne teste pas son intérêt. À refaire sur une chanson avec un vrai groupe, avec une variante témoin « batterie fixe » ajoutée au banc d'essai.
  - **Essai 2 (24 déc. 2026, « ravitoto » : batterie, guitare solo saturée ; une seule oreille, pistes `htdemucs`)** — test à l'aveugle du ton : **hybride 4,6** · batterie fixe seule 3,4 · Rubber Band 2,6 · moteur actuel 2,0 (sur 5). L'hybride (batterie fixe + basse replacée à la bonne octave + reste décalé avec Rubber Band) n'est jamais sous 4 et obtient 5 à −6, +6 et +8 (à +8 les trois autres méthodes ont 1). Le critère de la phase 0 sur le ton est atteint sur cette chanson : l'hybride est retenu comme méthode de référence **provisoire**. Réserves : une chanson, une oreille ; à confirmer sur une 2e chanson d'un autre style et avec une 2e personne ; Rubber Band est sous licence GPL (usage serveur à faire valider) ; il reste à comparer les modèles de séparation (`htdemucs` / `htdemucs_6s`, 604 s pour 5 min sur le PC de test sans carte graphique) et à juger les notes de la voix.
- **Livré en 1.11.0 (24 déc. 2026) — tranche « ton » des phases 1 et 2** : le programme de fabrication garde les pistes de Demucs (`htdemucs`) et fabrique à l'avance l'instrumental dans les 16 tons (−8 … +8, 12 tons −6 … +6 en 1.11.0) avec la méthode hybride (`scripts/karaoke/tonalite.py`), en Opus 48 kbps ; le site les chiffre et les publie (`tones` sur la fiche, `tones` dans le manifeste, `/media/{id}/tm3|tp2…`) ; le lecteur joue la version du bon ton (repli sur SoundTouch sans version). Choix : **pré-calcul à la fabrication** plutôt que rendu à la demande (Vercel ne peut pas lancer Rubber Band ; licence GPL côté serveur de fabrication seulement). Coût : 16 fichiers d'environ 1,5 à 2 Mo (≈ 25 à 30 Mo par chanson) dans le bucket ; fabrication : ≈ 6 à 7 minutes de plus par chanson sur 2 cœurs. **Non fait** : archivage privé des pistes d'origine, pistes séparées pour le mode musicien, voix lead / chœurs. **À faire pour en profiter** : recopier le workflow dans `.github/workflows/karaoke.yml`, et refaire les karaokés (le catalogue est à refaire de toute façon). **À vérifier** : durée réelle d'un traitement sur GitHub Actions, lecture d'Opus sur iPhone/Safari, 2e chanson et 2e auditeur pour confirmer l'hybride, validation juridique de Rubber Band (GPL).
- **Livré en 1.12.0 (24 déc. 2026) — décompte de batteur** : 4 claquements calés sur la pulsation, collés devant l'instrumental et toutes ses versions par ton ; paroles et accords reculés d'autant (`scripts/karaoke/decompte.py`). Réserves : calé sur un tempo constant (une chanson en tempo libre aura un décompte approximatif, signalé dans le rapport) ; **à écouter** sur de vraies chansons (niveau et timbre des claquements, justesse du « un temps avant »). Pas de décompte visuel dans le lecteur pour l'instant.
- Phase 1 — Pipeline v2 : pistes batterie, basse, guitare, claviers, autres, voix lead, voix chœurs ; contrôle « tout allumé = mix » ; détection des pistes présentes ; archivage privé des pistes d'origine ; manifeste enrichi.
- Phase 2 — Rendu du ton côté serveur : batterie jamais transposée, basse replacée à la bonne octave, reste transposé avec un moteur de qualité ; le lecteur reçoit un seul fichier (compatible TV). **Fait en 1.11.0 sous forme de pré-calcul** (voir plus haut) ; reste le rendu à la demande pour les tons demi-tons intermédiaires, s'il en faut un jour.
- Phase 3 — Notes : voix (contour toutes les 20 ms + notes), basse, claviers, guitare ; correction possible au back-office.
- Phase 4 — Mode musicien : lecteur multipistes, clavier virtuel, voix lead seule ou chœurs avec volume.
- Phase 5 — Score de concours karaoké : micro du chanteur comparé au contour de la voix originale.
- Phase 6 — Droits : étendre la demande d'autorisation aux artistes (pistes séparées, notes, concours).

Point technique à trancher en phase 0 : décoder plusieurs pistes en même temps coûte de la mémoire (≈ 85 Mo par piste de 4 min décodée), ce qui est une limite des appareils et non de la bande passante.

**Livré en 1.14.0 (24 déc. 2026) — traitement sur l'ordinateur de l'administrateur** : choix « Mon ordinateur / GitHub » au back-office, programme `scripts/karaoke/agent.py` (+ `agent.bat`) qui fait toute la chaîne, état en ligne / hors ligne affiché, bascule d'une demande vers GitHub. À essayer sur le vrai PC ; reprise automatique d'un traitement interrompu depuis la 1.14.1 ; pas de démarrage automatique avec Windows.

## B. Mode musicien (EN COURS — première version livrée en 1.13.0)

**Livré en 1.13.0 (24 déc. 2026)** : notes de chaque instrument présent enregistrées à la fabrication (`scripts/karaoke/notes.py` : voix et basse par suivi de hauteur, guitare / piano / autres par Basic Pitch après séparation à 6 sources, batterie par frappes) ; dans le lecteur, bouton « Musicien », icône par instrument, rouleau de notes + clavier, accord du moment, le tout suivant la transposition. **1.17.0 (25 déc. 2026)** : règles d'Andrianina — la référence d'une fiche est la chanson d'origine complète (voix comprise) et les accords sont calculés pour chaque piste présente ; les deux sont en place. Premier essai réel de bout en bout (Ravitoto, Bolo, droits confirmés par l'artiste) : téléchargement, séparation, calage et accords passés, échec à l'écriture de l'instrumental (dossier temporaire introuvable sous Windows), corrigé ; à relancer. **Livré en 1.16.0 (25 déc. 2026) — décision d'Andrianina : le lecteur reçoit les vraies pistes (une par instrument) et gère lui-même mélange, coupures et transposition.** Pistes publiées : batterie, basse, guitare, clavier, autres (par différence), voix, décompte. Lecteur : rangée « Son » pour couper / remettre chaque piste, transposition sur les pistes (batterie fixe, basse à l'octave, reste décalé par SoundTouch dans un fil à part), accord nommé d'après les notes de l'instrument. Les versions « sans instrument » de la 1.15.0 sont abandonnées. Pistes d'amélioration : séparer lead et chœurs ; moteur de transposition de meilleure qualité dans le navigateur (Signalsmith Stretch, licence MIT, à évaluer) ; volume par piste. **Livré en 1.15.0 (25 déc. 2026)** : instrumental sans chaque instrument présent (ton d'origine) et bouton « Couper … et jouer à sa place » dans le mode musicien ; option « Tout enregistrer » qui archive la piste FLAC de chaque instrument dans le bucket (`stems` sur la fiche, non publié). **Reste à faire** : versions sans instrument dans chaque ton (à refabriquer depuis l'archive), écoute de contrôle sur de vraies chansons (caisse claire / charleston et piano sont les moins sûrs), correction des notes au back-office, couper un instrument dans le son (publier les pistes séparées ; attention mémoire), voix lead / chœurs, tablature guitare / basse, contour de la voix pour le score des concours (phase 5 de A).

Couper un instrument pour le jouer soi-même, clavier virtuel, voix activables avec volume, voix lead seule pour s'entraîner. Première version du clavier virtuel : à partir des accords et de la mélodie (fiables), puis des notes transcrites.

**Livré en 1.18.0 (26 déc. 2026)** : coupure des pistes immédiate (toutes les pistes jouent ensemble, un volume par piste), bouton « Aucun », notes tenues par défaut (1 s et plus, détail sur demande), décompte aux baguettes en six coups sur deux mesures.

**À faire ensuite** : comparer sur l'ordinateur un autre relevé de notes que Basic Pitch — MuScriptor (Kyutai / Mirelo, juillet 2026, modèle ouvert multi-instruments) est le candidat ; mesurer sa durée sans carte graphique et la qualité sur Ravitoto et Kompoze avant de changer. Volume par piste. Vérifier la mémoire sur téléphone (250 Mo pour six pistes).

## C. Application TV (À FAIRE)

La TV affiche, le téléphone commande (QR code ou code à 4 chiffres : recherche, file d'attente, réglage du ton sur sa voix, micro).
- Étape 1 : repérer les TV dans les statistiques (agent utilisateur).
- Étape 2 : page `/tv` (grands textes, navigation à la télécommande) + appairage avec le téléphone.
- Étape 3 : applis empaquetées Samsung et LG, coque Android TV / Google TV / Fire TV.
- Plus tard : recherche vocale (le malagasy est mal reconnu : tester sur de vraies demandes), note guide et score depuis le micro du téléphone, Apple TV.
Contraintes venant du chantier A : la TV ne décode pas plusieurs pistes (mémoire) ; elle reçoit un fichier unique rendu par le serveur.

## D. Points ouverts de mise en production

Forfait Firebase Blaze (quota d'écritures des statistiques), connexion Gmail dans Messages, application Meta en mode Live, règles Firestore publiées (collections `plays`, `songStats`, `statsDaily`, `artistAuth`, `meta` en accès serveur seul), suppression des écoutes d'un compte supprimé, accès public du bucket à retirer, dimensions personnalisées GA4.
