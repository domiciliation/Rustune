<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
    <img src="docs/banner-light.svg" alt="Rustune : le lecteur Spotify de bureau, léger et à ton image" width="640">
  </picture>
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="Télécharger" src="https://img.shields.io/badge/T%C3%A9l%C3%A9charger-Windows%20x64%20%7C%20x86-fa2d48?style=for-the-badge&logo=windows&logoColor=white"></a>
</p>

<p align="center">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-2021-000000?logo=rust&logoColor=white">
  <img alt="React 18" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white">
  <img alt="Windows 10 et 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white">
  <img alt="Spotify Premium" src="https://img.shields.io/badge/Spotify-Premium-1DB954?logo=spotify&logoColor=white">
  <img alt="YouTube sans abonnement" src="https://img.shields.io/badge/YouTube-sans%20abonnement-FF0033?logo=youtube&logoColor=white">
  <img alt="Rustune n'ajoute aucune pub" src="https://img.shields.io/badge/Pub%20ajout%C3%A9e-aucune-2ea043">
</p>

---

**Rustune** remplace le client Spotify officiel sous Windows par un lecteur plus léger, entièrement personnalisable, avec **deux thèmes** (Apple Music et Spotify), un **mixeur audio 10 bandes**, des **paroles synchronisées**, la lecture de tes **fichiers locaux** et des **découvertes** qui sortent vraiment de tes habitudes.

Tu choisis comment écouter : avec **ton compte Spotify Premium**, ou **sans abonnement avec YouTube** et une clé API gratuite. **Rustune n'ajoute aucune pub**, n'a pas de serveur à lui et n'envoie aucune télémétrie.

## Spotify ou YouTube

| | Spotify | YouTube |
| --- | --- | --- |
| Abonnement | Premium | Aucun |
| À relier | Ton app développeur Spotify | Une clé API YouTube gratuite |
| D'où vient le son | Lecteur web officiel de Spotify | Lecteur intégré officiel de YouTube |
| Catalogue, pochettes et recherche | Spotify | Catalogue public de Deezer, sans compte |
| Favoris et playlists | Ceux de ton compte | Gardés sur ton PC |
| Clip dans « Titre en cours » et en plein écran | Non | Oui, depuis la chaîne officielle de l'artiste |
| Limite | Celles de Spotify | Environ 100 nouveaux titres par jour |

**Et la pub ?** Rustune n'en affiche aucune : ni bannière, ni coupure, ni titre sponsorisé. En mode YouTube, la vidéo passe par le lecteur officiel de YouTube, qui peut décider d'en montrer une sur certains clips ; Rustune ne la contrôle pas.

## Aperçu

<p align="center">
  <img src="docs/screenshots/accueil.jpg" alt="Accueil, thème Apple Music" width="49%">
  <img src="docs/screenshots/accueil-spotify.jpg" alt="Accueil, thème Spotify" width="49%"><br>
  <sub><b>Accueil</b> : thème Apple Music à gauche, thème Spotify à droite</sub>
</p>

<p align="center">
  <img src="docs/screenshots/daily-mix.jpg" alt="Daily Mix, thème Apple Music" width="49%">
  <img src="docs/screenshots/daily-mix-spotify.jpg" alt="Daily Mix, thème Spotify" width="49%"><br>
  <sub><b>Daily Mix</b> renouvelés chaque jour, avec recherche et tri</sub>
</p>

<p align="center">
  <img src="docs/screenshots/file-attente.jpg" alt="File d'attente modifiable"><br>
  <sub><b>File d'attente</b> modifiable : glisse un titre pour le déplacer</sub>
</p>

<p align="center">
  <img src="docs/screenshots/parametres.jpg" alt="Paramètres d'apparence"><br>
  <sub><b>Paramètres</b> : thèmes, couleur d'accent, verre, animations, feu</sub>
</p>

<p align="center">
  <img src="docs/screenshots/mini-lecteur.jpg" alt="Mini-lecteur" width="372"><br>
  <sub><b>Mini-lecteur</b> au premier plan (touche <kbd>M</kbd>)</sub>
</p>

<p align="center">
  <img src="docs/releases/v0.3.0-clip.jpg" alt="Extrait du clip dans le panneau Titre en cours"><br>
  <sub><b>Titre en cours</b> : extrait du clip en boucle, panneau en verre</sub>
</p>

<p align="center">
  <img src="docs/releases/v0.3.0-daily-mix.jpg" alt="Daily Mix avec 47 artistes et panneau en verre"><br>
  <sub><b>Mode YouTube</b> : un Daily Mix de 47 artistes, sans abonnement</sub>
</p>

## Fonctions

### Écoute
- Lecture par Spotify (Web Playback SDK) ou par YouTube (lecteur intégré) : aléatoire, répétition, file d'attente modifiable par glisser-déposer.
- **Fondu entre les titres** (durée et courbe réglables), pause en douceur, volume maximum, **minuterie de sommeil**.
- **Extrait du clip** (mode YouTube) : 10 secondes prises au hasard, en boucle, dans « Titre en cours », et le clip entier en plein écran. Seules les chaînes officielles des artistes sont utilisées pour l'image.
- **Mini-lecteur** au premier plan, vue plein écran, icône près de l'horloge avec commandes, lancement avec Windows.
- **Paroles synchronisées** via [LRCLIB](https://lrclib.net) : seuls le titre, l'artiste, l'album et la durée sont envoyés.
- **Discord** (mode YouTube) : pochette, photo de l'artiste, titre, progression et boutons sur ton profil, réglables dans les Paramètres.
- Nom et icône « Rustune » dans le mélangeur de volume de Windows.

### Découverte
- **Titres proposés sans tes favoris** : chaque jour, des artistes proches de tes styles et d'autres sans aucun rapport avec tes écoutes, un titre par artiste à chaque tour pour ne jamais retomber sur les mêmes.
- **Daily Mix** renouvelés chaque jour : en mode YouTube, chacun mélange des dizaines d'artistes du même style.
- **Mix par ambiance** : sport, concentration, nuit, soirée, détente, route, mélancolie, bonne humeur.
- **« Pas intéressé »** au clic droit : ce titre et ce style reviennent moins. Un titre zappé ne compte pas comme une écoute.
- Nouveautés de tes artistes, anciens favoris, radio d'un titre.
- **Colle un lien Spotify** (titre, album, artiste ou playlist) dans la recherche : il s'ouvre directement.
- Recherche par titre, artiste, album et playlist ; pages artiste, album et playlist avec recherche et tri.

### Bibliothèque
- Titres favoris, playlists (création, ajout de titres), albums et artistes suivis.
- **Fichiers locaux** : dossiers analysés (mp3, flac, m4a, ogg, wav, opus, aac) ou fichiers ajoutés à la main.
- Copies des données sur le disque : l'app reste utilisable quand Spotify limite les demandes ou est injoignable.

### Apparence et son
- Deux thèmes, couleur d'accent libre, **fond d'écran** avec flou et assombrissement, listes compactes, zoom de l'interface.
- Barre du lecteur réordonnable : tu choisis les boutons et leur ordre.
- **Mixeur audio** via [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) (optionnel) : égaliseur 10 bandes, basses, aigus, balance, largeur stéréo, anti-saturation automatique et préréglages (Basses, Rap, Électro, Rock, Voix, Nuit).

## Raccourcis

| Touche | Action |
| --- | --- |
| <kbd>Espace</kbd> | Lecture / pause |
| <kbd>K</kbd> | Couper ou remettre le son |
| <kbd>M</kbd> | Mini-lecteur |
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Rechercher |
| <kbd>Échap</kbd> | Fermer la vue plein écran |

## Télécharger

Les exécutables sont dans les [**Releases**](../../releases/latest) :

| Fichier | Pour |
| --- | --- |
| `Rustune-x64.exe` | Windows 64 bits (la grande majorité des PC) |
| `Rustune-x86.exe` | Windows 32 bits |

Prérequis : Windows 10 ou 11 (avec WebView2, déjà présent sur Windows 11) et, au choix, un compte Spotify **Premium** ou un compte Google pour la clé YouTube gratuite.

## Première connexion

Au lancement, choisis **Continuer avec Spotify** ou **Continuer avec YouTube**. Tu peux changer plus tard.

### Avec Spotify Premium

Rustune ouvre le tableau de bord développeur Spotify, retrouve ou prépare l'app « Rustune » (Redirect URI `http://127.0.0.1:8888/callback`) puis récupère son Client ID. Il te reste à accepter les conditions de Spotify et à cliquer sur « Save ». Tu peux aussi saisir un Client ID à la main dans « Options Spotify ».

### Avec YouTube, sans abonnement

1. Clique sur **Continuer avec YouTube**, puis connecte-toi à Google dans la fenêtre qui s'ouvre. Rustune te guide dans la console Google pour créer la clé.
2. Si Google refuse la connexion dans cette fenêtre, clique sur **Ouvrir dans mon navigateur**, crée la clé, puis copie-la.
3. Tu as déjà une clé ? Colle-la directement dans le champ prévu.

Pour créer la clé à la main :

1. Ouvre la [console Google Cloud](https://console.cloud.google.com/) et crée un projet.
2. Active [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com).
3. Dans [Identifiants](https://console.cloud.google.com/apis/credentials), choisis « Créer des identifiants » puis « Clé API ».
4. Copie la clé (elle commence par `AIza`) dans Rustune. Tu peux la limiter à « YouTube Data API v3 » pour plus de sécurité.

**La limite gratuite.** Google offre 10 000 unités par jour et une recherche en coûte 100, soit environ 100 nouveaux titres par jour. Un titre déjà trouvé est gardé en mémoire et ne consomme plus de recherche.

## Compiler soi-même

Prérequis : [Node.js](https://nodejs.org) 20+ et [Rust](https://rustup.rs).

```powershell
npm install
npm run tauri dev      # développement
npm run tauri build    # exécutable de production
```

Aperçu de l'interface seule, avec des données fictives, dans un navigateur :

```powershell
npm run dev
```

Les deux `.exe` des Releases sont compilés par GitHub Actions ([`release.yml`](.github/workflows/release.yml)) dès qu'un tag `v*` est poussé :

```powershell
git tag v0.3.0
git push origin v0.3.0
```

## Données et vie privée

- Le Client ID et les copies de données sont dans le dossier de configuration de l'app ; le jeton de connexion est dans le Gestionnaire d'identifiants de Windows.
- Rustune ne lit ni ne modifie le flux audio de Spotify : le mixeur agit au niveau de Windows.
- La clé YouTube, et en mode YouTube tes favoris, playlists et écoutes, restent sur ton PC.
- En mode YouTube, les recherches de musique vont à l'API publique de Deezer et les recherches de vidéos à Google, avec ta clé.
- L'affichage Discord est activé par défaut : le titre lu avec YouTube est visible sur ton profil. Il se coupe dans les Paramètres.
- Aucune télémétrie, aucun compte Rustune, aucune pub ajoutée.

## Structure

| Dossier | Contenu |
| --- | --- |
| `src/` | Interface React + TypeScript : vues, lecteur, réglages, mixes, paroles |
| `src-tauri/src/` | Rust : authentification, cache et quotas, catalogue, liaison YouTube, fichiers locaux, mixeur, icône système |
| `docs/` | Logo, bannière et captures d'écran de ce README |
| `.github/workflows/` | Compilation et publication des `.exe` |

## Avertissement

Projet personnel, non affilié à Spotify AB, Apple, Google ni Deezer. « Spotify », « Apple Music », « YouTube » et « Deezer » sont des marques de leurs propriétaires.
