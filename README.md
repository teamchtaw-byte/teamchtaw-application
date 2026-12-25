# Team Chtaw

Team Chtaw est une plateforme communautaire : un site public présente l'application, une PWA (application web installable) sert les membres, et une API commune gère les comptes, les groupes, les messages, les sondages, les séances et les présences.

Ce dépôt est un **monorepo**. Il contient trois applications indépendantes :

| Dossier | Rôle | Technologies | Port local |
| --- | --- | --- | --- |
| `chtaw-team-backend/` | API REST, temps réel et notifications | NestJS 11, Prisma 7, PostgreSQL, Socket.IO | `3002` |
| `chtaw-team-pwa/` | Application des membres (PWA) | Next.js 16, React 19, TypeScript, Tailwind CSS 4 | `3001` |
| racine (`src/`) | Site vitrine public | TanStack Start, Vite 8, React 19, Nitro | `3000` |

> Ce dépôt ne contient aucune clé, aucun secret et aucune base de données de production. Les fichiers `.env` et `.env.local` restent privés et ne doivent jamais être poussés sur GitHub.

## Documentation

| Document | Contenu |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Vue d'ensemble, composants, flux d'authentification et temps réel |
| [Fonctionnalités et rôles](docs/FONCTIONNALITES.md) | Rôles, espaces (membre, organisateur, admin) et pages |
| [Installation locale](docs/INSTALLATION.md) | Prérequis, lancement, variables d'environnement, Firebase |
| [API](docs/API.md) | Routes REST, temps réel, erreurs, limites de débit |
| [Base de données](docs/BASE-DE-DONNEES.md) | Modèles, migrations, rôles SQL, sauvegarde |
| [Sécurité](docs/SECURITE.md) | Sessions, jetons, CSP, téléversements, secrets |
| [Tests](docs/TESTS.md) | Tests unitaires, tests isolés, tests navigateur |
| [Déploiement](docs/DEPLOIEMENT.md) | Production sur VPS, mise à jour, sauvegarde, retour arrière |

## Démarrage rapide (Windows)

Prérequis :

- Node.js 22.13+ ou 24 LTS et npm ;
- Docker Desktop avec le moteur Linux, pour PostgreSQL 17 ;
- trois terminaux. Ports locaux : `5434` (PostgreSQL), `3002` (API), `3001` (PWA), `3000` (site).

Le plus simple : démarrer Docker Desktop, puis double-cliquer sur `lancer-team-chtaw.bat`. Le premier lancement installe les dépendances, crée des secrets locaux dans `chtaw-team-backend/.env`, ouvre ce fichier pour saisir `SEED_ADMIN_EMAIL` et `SEED_ADMIN_PASSWORD`, applique les migrations et ouvre le site et la PWA.

Le lancement manuel est décrit dans [docs/INSTALLATION.md](docs/INSTALLATION.md).

Adresses locales (utiliser `127.0.0.1`, pas `localhost`, pour que les cookies de session fonctionnent) :

- Site : `http://127.0.0.1:3000/`
- PWA : `http://127.0.0.1:3001/`
- API : `http://127.0.0.1:3002/api/v1`
- Documentation Swagger : `http://127.0.0.1:3002/docs`

## Rôles

| Rôle | Accès |
| --- | --- |
| `USER` | Espace membre : groupes, messages, sondages, séances, calendrier, présences, notifications |
| `COLLABORATOR` | Espace organisateur : création de séances, feuilles de présence, rapports, alertes d'absence |
| `ADMIN` | Administration : utilisateurs, approbations, groupes, établissements, statistiques, demandes de contact |

Un compte doit être approuvé (`APPROVED`) et son adresse e-mail vérifiée avant d'accéder aux espaces internes. Voir [docs/FONCTIONNALITES.md](docs/FONCTIONNALITES.md).

## Scripts principaux

| Où | Commande | Effet |
| --- | --- | --- |
| `chtaw-team-backend/` | `npm run dev` | Lance l'API en développement |
| `chtaw-team-backend/` | `npm run build` / `npm start` | Compile vers `dist/` puis exécute `dist/main.js` |
| `chtaw-team-backend/` | `npm run prisma:generate`, `npm run db:migrate`, `npm run db:seed` | Client Prisma, migrations, compte admin initial |
| `chtaw-team-backend/` | `npm run typecheck`, `npm run lint`, `npm test` | Vérifications unitaires |
| `chtaw-team-backend/` | `npm run test:integration` | Tests d'intégration sur PostgreSQL jetable (Docker) |
| `chtaw-team-pwa/` | `npm run dev`, `npm run build`, `npm start` | Développement, construction, exécution |
| `chtaw-team-pwa/` | `npm run typecheck`, `npm run lint`, `npm test` | Vérifications PWA |
| racine | `npm run dev`, `npm run build`, `npm start` | Site vitrine (Vite, sortie `.output/server/index.mjs`) |
| racine | `npm test`, `npm run lint` | Tests et lint du site |

## Structure du dépôt

```text
.
├── chtaw-team-backend/        API NestJS (src/, prisma/, test/, scripts/)
├── chtaw-team-pwa/            PWA Next.js (src/app, src/components, src/services, src/features, public/)
├── src/                       Site vitrine TanStack Start (routes, composants, textes)
├── public/                    Ressources du site (images, vidéos, favicons)
├── docs/                      Documentation détaillée
├── lancer-team-chtaw.bat      Lanceur local Windows
└── package.json               Scripts du site vitrine
```

## Bonnes pratiques

- Ne jamais committer `.env`, `.env.local`, une clé de service Firebase, un mot de passe ou une sauvegarde.
- Les variables `VITE_*` (site) et `NEXT_PUBLIC_*` (PWA) sont visibles dans le navigateur : n'y mettre aucun secret.
- Ne jamais exécuter `prisma migrate reset` ou une commande destructive sur la base de production.
- Toute mise à jour passe par GitHub puis par la procédure de [déploiement](docs/DEPLOIEMENT.md).
