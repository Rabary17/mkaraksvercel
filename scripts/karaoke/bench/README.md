# Banc d'essai « phase 0 » — qualité du ton, pistes séparées, notes, compression

But : décider avec des **écoutes réelles** avant de construire le nouveau processus de fabrication.
Ce kit répond à quatre questions, chacune avec ses fichiers à écouter :

1. **Séparation** : quel modèle sépare le mieux (batterie, basse, voix, claviers, guitare) ? Quelles pistes sont réellement présentes dans la chanson ? La voix lead se sépare-t-elle des chœurs ?
2. **Ton** : à +4, +6, +8 ou −6, le moteur actuel du site, Rubber Band, « batterie fixe » seule (témoin) et « batterie fixe + basse replacée à la bonne octave » : laquelle sonne le mieux ? (test à l'aveugle)
3. **Notes** : la mélodie chantée, la basse et les autres instruments sont-ils bien retrouvés ? Visionneuse piano-roll + clavier virtuel.
4. **Compression** : combien pèsent toutes les pistes ensemble en MP3 / AAC / Opus, pour quelle perte ?

## Installation (une fois)

Python 3.10 à 3.13, Node.js (déjà là pour le site) et un **ffmpeg « full »** (il faut le filtre `rubberband`) :

```
winget install Gyan.FFmpeg        # puis rouvrir le terminal
pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 torchaudio==2.8.0
pip install -r scripts/karaoke/requirements.txt -r scripts/karaoke/bench/requirements-bench.txt
```

Sans carte graphique NVIDIA tout fonctionne mais lentement (séparation ≈ 1 à 2 fois la durée du morceau avec `htdemucs`).
Avec une carte NVIDIA : installer la version CUDA de torch et ajouter `--appareil cuda`.

À lancer depuis le dossier du projet (`mkaraks-web`).

## Utilisation

Mets 3 à 5 chansons **complètes** (mix d'origine, pas l'instrumental) dans un dossier `essais/`, de styles différents :
une ballade, une pop rythmée, une avec beaucoup de claviers, une avec des chœurs marqués, une malgache.

```
python scripts/karaoke/bench/bench.py tout essais/chanson1.mp3 --modeles htdemucs,htdemucs_6s --karaoke
```

Les résultats arrivent dans `resultats/<chanson>/` :

| Dossier | Contenu |
|---|---|
| `separation/<modèle>/` | une piste par instrument (`drums`, `bass`, `other`, `vocals`, + `guitar`/`piano` pour `htdemucs_6s`, + `lead`/`choeurs` avec `--karaoke`) et `separation.json` (niveau de chaque piste, présence, fidélité de la somme) |
| `ton/test_aveugle.html` | à ouvrir dans le navigateur : 4 versions mélangées par décalage, notes de 1 à 5, bouton « Révéler » |
| `notes/visionneuse.html` | piano-roll et clavier virtuel synchronisés avec la piste ; `*.json` = notes `[début s, durée s, note MIDI, vélocité]` et `voix_contour.json` (hauteur chantée toutes les 20 ms, base du futur score de concours) |
| `codec/` | fichiers compressés à écouter + tableau des poids dans le terminal |

Refaire seulement le test du ton sur des pistes déjà séparées (rapide, sans nouvelle séparation) :
`python scripts/karaoke/bench/bench.py ton --pistes resultats/<chanson>/separation/htdemucs --sortie resultats/<chanson>/ton2 --decalages=-4,4,6`

Chaque étape peut aussi être lancée seule : `separer`, `ton`, `notes`, `codec` (voir `--help`).
On peut refaire `ton`, `notes` et `codec` sur n'importe quel dossier de pistes (par exemple après avoir changé de modèle).

## Ce qu'il faut regarder à l'écoute

- **Séparation** : écoute `bass`, `drums`, `other` seuls. Y a-t-il des morceaux d'autres instruments (la voix dans `other`, la caisse claire dans `bass`) ? Les pistes marquées « ABSENTE » doivent l'être vraiment. Compare `htdemucs` et `htdemucs_6s` : le piano de `htdemucs_6s` est connu pour être faible, la guitare meilleure.
- **Ton** : fais le test à l'aveugle au casque. Regarde surtout les attaques de batterie (flou ?), la basse (présente ? boueuse ?) et les nappes (effet « sous l'eau » ?). Critère de passage de la phase 0 : la méthode hybride (ou Rubber Band) est nettement meilleure que l'actuelle à +4 et +6.
- **Notes** : charge la voix, la basse puis `other`. La voix doit coller à la mélodie (c'est ce qui servira au score). Les notes de `other` seront approximatives : noter si les accords sont reconnaissables.
- **Compression** : compare à l'écoute MP3 192 (actuel), AAC 128 et Opus 96/64. L'« écart dB » est un repère, pas un verdict.

## Précisions

- Le moteur « actuel » est exactement celui du site (`soundtouchjs`, lancé avec Node depuis ce projet) : la comparaison est donc honnête.
- Les trois versions d'un même décalage sont ramenées au **même niveau sonore**, sinon la plus forte paraîtrait la meilleure.
- Rubber Band : sa licence est GPL (licence commerciale possible). Ici il ne sert qu'à tester ; l'usage en production côté serveur est à faire valider.
- `make_synth.py` fabrique un morceau synthétique pour vérifier que l'outil tourne (aucun droit en jeu) ; il ne sert pas à juger la qualité.
- Les modèles se téléchargent au premier lancement (quelques centaines de Mo) ; les chansons de test ne quittent pas ton ordinateur.
- Utiliser uniquement des chansons dont tu as le droit de te servir pour ces essais.
- Non vérifié sur de vraies chansons : toutes les mesures du kit ont été contrôlées sur un morceau synthétique seulement.
