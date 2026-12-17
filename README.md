# Carbonopoly – outil d'aide à la partie

Site web qui accompagne une partie de **Carbonopoly**, le serious game où chaque équipe dirige une briqueterie familiale pendant six ans : acheter de l'argile, la transformer en briques, livrer des clients de plus en plus exigeants… et compter chaque tonne de CO2.

Il suit le **Script de jeu v2** (déroulé détaillé d'une partie) et le cahier des charges.

## Ce que fait l'outil

- **L'animateur** crée une session et obtient un code à 6 caractères (avec QR code) à projeter.
- **Chaque équipe** crée sa briqueterie avec ce code. Ses coéquipiers la rejoignent sur leur propre appareil avec le **code PIN** de l'équipe.
- **L'animateur pilote les 9 phases** de chaque année (réglementation, événement, contrats, usines, pioche, enchères, production, livraison, bilan) avec un minuteur, le texte à dire, et un bouton « Phase suivante ».
- **Les équipes décident sur leur écran** : achat et revente d'usines, pioche et cartes (outils et coups bas), offres secrètes aux enchères, production, briques gardées en stock.
- **L'outil applique les règles** : enchères servies du plus offrant au moins offrant, fonctionnement et CO2 des usines, ratio carbone du tour, plafonds carbone des contrats, pénalités, réglementations et événements, pas d'emprunt.
- **Le carbone est public, la trésorerie est cachée** : chaque équipe ne voit que sa propre trésorerie, la piste carbone est visible de tous.
- **Fin de partie** : classement à la seule trésorerie puis une fois le carbone compté, courbes par année, trame de débriefing.
- L'écran principal de l'animateur **peut être projeté** : il ne montre ni trésoreries, ni contrats, ni offres. Ces informations sont dans un **onglet confidentiel** (`#/animer/{id}/coulisses`), avec les codes PIN, le résultat des enchères, le journal et la correction de compte.
- Chaque validation d'équipe (contrat, usines, offres, production, livraison) est **définitive**. Le contrat peut être accepté, refusé ou repioché une fois par an pour 1 k€.
- L'animateur peut **annuler la dernière phase** et **corriger un compte** (carte jouée sur table, erreur de saisie).

## Comment c'est construit

- React + TypeScript + Vite, sans serveur à soi.
- **Supabase** (projet `carbonopoly`) garde les sessions, les équipes et les décisions. Pas de compte utilisateur : l'animateur et chaque appareil d'équipe reçoivent un jeton secret, et toutes les écritures passent par des fonctions de la base qui le vérifient (voir `supabase/migrations`).
- Le **moteur de règles** (`src/game/engine.ts`) tourne dans le navigateur de l'animateur, qui fait autorité : **son onglet doit rester ouvert pendant la partie**.
- Tous les chiffres et les cartes sont dans `src/game/data.ts` : on rééquilibre le jeu en modifiant ce seul fichier.

## Lancer en local

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests du moteur de règles
npm run build    # site statique dans dist/
```

L'adresse et la clé publique Supabase sont déjà dans `src/lib/supabase.ts` ; on peut les remplacer par des variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_KEY` (voir `.env.example`).

## Mettre en ligne

Le dossier `dist/` est un site statique : il se publie tel quel sur GitHub Pages (workflow fourni dans `.github/workflows/pages.yml`), Netlify ou Vercel.
