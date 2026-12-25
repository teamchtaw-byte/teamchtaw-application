# Tests

Chaque application possède ses propres tests. Les scripts « sûrs » sont regroupés dans `chtaw-team-backend/scripts/safe-command.mjs` et construisent un environnement synthétique : ils ne lisent jamais le `.env` réel.

## Backend (`chtaw-team-backend/`)

| Commande | Effet |
| --- | --- |
| `npm test` | Tests unitaires Jest (`scripts/safe-command.mjs backend:test`) |
| `npm run test:safety` | Tests des garde-fous de test (`node --test scripts/test-safety.test.cjs`) |
| `npm run typecheck` | Vérification TypeScript (`tsc --noEmit`) |
| `npm run lint` | ESLint sur `src`, `test`, `prisma/seed.ts` |
| `npm run build` | Compilation TypeScript vers `dist/` |
| `npm run test:integration` | Tests d'intégration sur une base PostgreSQL jetable (voir ci-dessous) |
| `npm run test:isolated` | Alias de `test:integration` |
| `npm run test:migration` | Test isolé de la migration collaborateur |
| `npm run test:firebase` | Tests Firebase avec l'émulateur local |
| `npm run test:frontend:isolated` | API isolée sur le port `3102` + tests d'intégration PWA |

### Tests d'intégration isolés

`node scripts/run-isolated-tests.mjs` :

1. démarre un conteneur Docker `postgres:17-alpine` jetable (port publié sur `127.0.0.1` uniquement, base au nom aléatoire `chtaw_test_…`) ;
2. refuse de démarrer si un port requis est déjà utilisé ;
3. ignore le `.env` réel et refuse toute `DATABASE_URL` héritée de l'appelant ;
4. applique les migrations sur la base jetable ;
5. exécute les suites Jest d'intégration, chacune dans sa propre base ;
6. arrête le conteneur à la fin et le conserve pour inspection (aucun volume supprimé).

Prérequis : Docker démarré. Aucune base de développement ou de production n'est utilisée.

Options utiles : `node scripts/run-isolated-tests.mjs --frontend`, `--firebase`, `--migration`, `--messages`, `--poll-results`, `--student-attendance`, `--calendar`, `--media`, `--members`, `--analytics`, `--attendance`, `--collaborator`, `--notifications`, `--mandatory`, `--audit`, `--shared`, `--corrections`, `--student-booking`, `--notification-priority`, `--message-deletion`.

Le mode `--firebase` exige `firebase-tools` installé localement (émulateur Auth sur les ports `9099`, `4408`, `4508`, projet de démonstration `demo-chtaw-collaborator`). La production n'est jamais utilisée comme solution de repli.

## PWA (`chtaw-team-pwa/`)

| Commande | Effet |
| --- | --- |
| `npm test` | Tests Vitest unitaires puis tests d'interface (`vitest` + `vitest.ui.config.ts`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint sur `src` |
| `npm run test:integration` | Tests d'intégration PWA contre l'API isolée |
| `npm run test:browser` | Tests Playwright |
| `npm run build` | Build Next.js (production ; voir contraintes d'URL ci-dessous) |

Les tests d'interface utilisent `jsdom` et Testing Library ; les tests navigateur utilisent Playwright (`playwright.config.ts` et configurations associées).

`npm test` passe par `safe-command.mjs pwa:test` et `pwa:ui`, qui fixent un environnement de test sans secret. Pour `pwa:build`, le script utilise le domaine réservé `https://api.example.invalid` : un build de test n'intègre jamais une destination de déploiement réelle.

## Site vitrine (racine)

| Commande | Effet |
| --- | --- |
| `npm test` | Tests Vitest (`src/test/*.test.tsx`) |
| `npm run lint` | ESLint |
| `npm run build` | Build Vite/Nitro vers `.output/` |

## Bonnes pratiques

- Ne lancez jamais un test d'intégration avec la `DATABASE_URL` de production.
- Ne modifiez pas les tests pour masquer une régression : corrigez la cause.
- Ajoutez un test unitaire pour toute règle métier (les règles pures vivent dans `chtaw-team-pwa/src/features/` et `chtaw-team-backend/src/**`).
- Les tests ne doivent contenir aucun identifiant réel ; utilisez des noms et adresses fictifs.
- Avant une mise en production : exécuter au minimum `npm run typecheck`, `npm run lint`, `npm test` dans les trois applications, puis `npm run build` pour le backend et le site, et un build PWA dans les conditions de production.
