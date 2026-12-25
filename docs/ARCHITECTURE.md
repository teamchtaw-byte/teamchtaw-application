# Architecture

Cette page décrit les composants de Team Chtaw et la façon dont ils communiquent.

## Vue d'ensemble

```text
                              HTTPS
  Navigateur  ───────────────────────────────────────────────►  Caddy (reverse proxy, TLS)
  (site, PWA, API)                                                   │
                                                                     ├─► teamchtaw.com        ─► site vitrine       127.0.0.1:3000
                                                                     ├─► app.teamchtaw.com    ─► PWA Next.js        127.0.0.1:3001
                                                                     │      └─ /api/* ─────────► API NestJS          127.0.0.1:3002
                                                                     └─► api.teamchtaw.com    ─► API NestJS          127.0.0.1:3002
                                                                                                   │
                                        Socket.IO (namespace /community) ◄───────────────────────┤
                                                                                                   ├─► PostgreSQL (127.0.0.1:5432, base chtaw)
                                                                                                   ├─► Firebase Auth (optionnel, AUTH_PROVIDER=firebase)
                                                                                                   └─► Web Push (VAPID) / e-mail (Resend, optionnel)
```

En développement local, il n'y a pas de Caddy : le navigateur appelle directement le site (`3000`), la PWA (`3001`) et l'API (`3002`). La PWA utilise alors `NEXT_PUBLIC_API_URL=http://127.0.0.1:3002/api/v1`. En production, elle peut appeler l'API directement (`https://api.teamchtaw.com`) ou par le même domaine (`/api/v1`, proxifié par Caddy).

## Les trois applications

### 1. Backend — `chtaw-team-backend/`

API NestJS 11 en TypeScript, exposée sous le préfixe global `/api/v1`.

| Élément | Détail |
| --- | --- |
| Point d'entrée | `src/main.ts` → `dist/main.js` |
| Configuration | `src/config/environment.ts` (validation stricte des variables au démarrage) |
| Mise en place HTTP | `src/bootstrap.ts` : Helmet, CORS avec identifiants, limite de corps 32 Ko, préfixe `/api/v1`, Swagger sur `/docs`, Socket.IO |
| Accès aux données | Prisma 7 avec `@prisma/adapter-pg`, schéma `prisma/schema.prisma` |
| Documentation interactive | Swagger (`/docs`) quand `SWAGGER_ENABLED=true` (valeur par défaut en développement, `false` en production) |
| Santé | `GET /api/v1/health` vérifie la base (`SELECT 1`) |

Modules principaux (`src/`) :

| Module | Responsabilité |
| --- | --- |
| `auth` | Connexion, inscription, jetons JWT, sessions de rafraîchissement, Firebase, liens de compte |
| `users` | Profil (`/users/me`), membres, photos de profil, statistiques, export des étudiants, bannissement/désactivation |
| `collaborators` | Comptes administrateurs et organisateurs (collaborateurs), invitations, droits par groupe |
| `approvals` | File d'approbation des inscriptions et historique des décisions |
| `groups` | Groupes, membres, annuaire, demandes d'adhésion |
| `messages` | Historique et envoi de messages, suppression, signalement, mentions |
| `polls` | Sondages ordinaires et séances, votes, résultats, calendrier personnel, présences, alertes d'absence |
| `notifications` | Notifications en base, préférences, abonnements Web Push, worker d'envoi |
| `uploads` | Photos de groupe (redimensionnement WebP), miniatures, galerie, stockage durable |
| `establishments` | Établissements (écoles) et suggestions d'établissements |
| `analytics` | Statistiques d'administration |
| `contact` | Formulaire de contact public et traitement par les administrateurs |
| `realtime` | Passerelle Socket.IO `/community` (messages en direct, événements de groupe, sessions) |
| `common` | Accès et rôles (`access.ts`), événements internes (`events.ts`), visibilité, pagination, présentateurs, filtres d'erreur |
| `prisma` | Service Prisma partagé |

### 2. PWA — `chtaw-team-pwa/`

Application Next.js 16 (routeur App Router), React 19, TypeScript, Tailwind CSS 4, Zustand, Recharts, Socket.IO client et SDK Firebase (optionnel).

| Élément | Détail |
| --- | --- |
| Pages | `src/app/` (groupes de routes `(auth)`, `(user)`, `(collaborator)`, `(admin)` + pages publiques) |
| Client HTTP | `src/services/api-client.ts` : jeton d'accès en mémoire, rafraîchissement automatique par cookie, file d'attente des requêtes |
| Authentification | `src/services/auth.service.ts` (mode `legacy` ou `firebase`), `src/services/firebase.ts` |
| Temps réel | `src/services/realtime.service.ts` (Socket.IO, jeton dans `handshake.auth.token`) |
| Services métier | `src/services/*.service.ts` (groupes, messages, sondages, présences, calendrier, notifications, médias, etc.) |
| Logique pure testée | `src/features/*.ts` (règles de vote, statistiques, navigation, actions groupées…) |
| Magasins d'état | `src/stores/` (préférences, notifications, communauté) |
| Textes | `src/lib/*-copy.ts` + `src/lib/i18n.ts` (libellés français et anglais) |
| PWA | `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, page `/install` |
| Sécurité du navigateur | En-têtes CSP et autres dans `next.config.ts` |

Modes de sortie :

- développement : `next dev` sur `127.0.0.1:3001` ;
- production : `CHTAW_STANDALONE=1 npm run build` produit un serveur autonome dans `.next/standalone/server.js` (les dossiers `public/` et `.next/static/` doivent y être copiés) ;
- `CHTAW_LOCAL_BUILD=1` autorise un build de production avec des URL HTTP locales (`127.0.0.1`).

Variables publiques intégrées au moment du build : `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_AUTH_PROVIDER`, `NEXT_PUBLIC_FIREBASE_*`. Si `NEXT_PUBLIC_API_URL` est vide en production, le client utilise `/api/v1` sur le même domaine. `BACKEND_URL` (facultatif) active une réécriture Next.js `/api/v1/*` vers le backend.

### 3. Site vitrine — racine (`src/`)

Site public construit avec TanStack Start, Vite et Nitro.

| Élément | Détail |
| --- | --- |
| Pages | `/` (une page : carrousel, guide, FAQ, contact, téléchargement/installation), `/robots.txt`, `/sitemap.xml` |
| Langues | Français et anglais (`?lang=fr|en`, mémorisé dans `localStorage`) |
| Textes et SEO | `src/lib/site-copy.ts`, `src/lib/seo.ts` (métadonnées, données structurées JSON-LD) |
| Contact | `src/components/site/ContactForm.tsx` envoie `POST` à `VITE_CONTACT_API_URL` (par défaut `/api/v1/contact` du backend) |
| Liens | `VITE_PWA_URL` (bouton d'installation de la PWA), `VITE_SITE_URL` |
| Sortie serveur | `.output/server/index.mjs` après `npm run build` |

## Flux d'authentification

L'API émet ses propres jetons dans les deux modes (`AUTH_PROVIDER=legacy` ou `firebase`) :

1. **Mode `legacy`** : le client envoie `email` et `password` à `POST /api/v1/auth/login`. Le backend vérifie le mot de passe haché avec Argon2id.
2. **Mode `firebase`** : le client se connecte d'abord à Firebase Authentication (SDK web), obtient un jeton d'identité (`idToken`), puis l'envoie à `POST /api/v1/auth/firebase`. Le backend vérifie le jeton avec Firebase Admin, crée ou retrouve l'utilisateur, puis émet ses propres jetons.
3. Dans les deux cas, la réponse contient `accessToken` (JWT court, 900 s par défaut), `userId` et `sessionId`. Un jeton de rafraîchissement (7 jours par défaut) est stocké dans une session `RefreshSession` (haché) et placé dans un cookie `HttpOnly` pour les navigateurs.
4. Les requêtes suivantes portent `Authorization: Bearer <accessToken>`. En cas de 401, le client appelle `POST /api/v1/auth/refresh` (cookie + en-tête `X-Session-Transport: cookie`) ; le jeton de rafraîchissement est **rotaté** à chaque usage.
5. La déconnexion révoque la session en base (`POST /auth/logout` ou `POST /auth/logout-browser`) et la passerelle temps réel déconnecte les sockets de cette session (événement interne `session:revoked`).

Après l'authentification, deux gardes s'appliquent à chaque requête HTTP (sauf routes `@Public()`) :

- `JwtGuard` : vérifie le jeton d'accès ;
- `PermissionsGuard` : exige un compte `APPROVED` et une adresse e-mail vérifiée, sauf routes `@AllowUnapproved()` ; `@Admin()` exige le rôle `ADMIN` ; `@Organizer()` accepte `ADMIN` ou `COLLABORATOR`.

## Temps réel (Socket.IO)

- Espace de noms : `/community`, sur le même port que l'API (`3002`).
- Connexion : le client fournit le jeton d'accès dans `socket.handshake.auth.token`. Le serveur le vérifie, refuse les comptes non vérifiés, joint les salons `user:<id>` et `session:<id>` et déconnecte le socket à l'expiration du jeton.
- Salons de groupe : `group:<id>`, rejoignables avec `group:join` après contrôle d'accès au groupe.
- Messages du client : `group:join`, `group:leave`, `message:send` (le message passe par le même service que l'API REST).
- Événements du serveur : `session:ready`, `message:created`, `message:deleted`, `poll:created`, `poll:updated`, `poll:deleted`, `group:updated`, `group:removed`, `group:member-added`, `group:member-removed`, `user:reviewed`, `user:deleted`, `session:revoked`, `notification:changed`.
- Limites : 60 paquets par minute et par socket, tampon maximal 16 Ko, origines CORS limitées à `CORS_ORIGINS`. Les charges utiles des sondages sont filtrées selon l'audience de l'utilisateur (`pollAudiencePayload`).

## Notifications

- Un événement interne (`DomainEvents`) est publié après chaque création de message ou de sondage.
- `NotificationsWorker` (dans le processus backend) traite les événements, crée les lignes `Notification` (avec clé d'unicité `userId + sourceKey`), gère les rappels de séance (`SessionReminderDelivery`) et envoie les notifications Web Push via `web-push` (VAPID) aux abonnements `PushSubscription`, avec suivi et nouvelles tentatives dans `PushDelivery`.
- Les e-mails d'invitation et de réinitialisation de mot de passe (mode `legacy`) sont envoyés via l'API Resend quand `RESEND_API_KEY`, `ACCOUNT_EMAIL_FROM` et `ACCOUNT_ACTION_ORIGIN` sont configurés. Le lien contient un jeton à usage unique valable 1 heure, placé dans le fragment d'URL (`/account-action#<jeton>`).
- En mode Firebase, les e-mails de vérification et d'action sont envoyés par Firebase Authentication.

## Médias et téléversements

- Photos de groupe : `POST /api/v1/groups/:groupId/photos` (JPEG, PNG, WebP ou GIF, 25 M de pixels au plus, 5 Mo par défaut), converties en WebP (qualité 85) avec `sharp`, vignettes générées, stockées selon `MEDIA_STORAGE` :
  - `local` : dossier `UPLOAD_DIR` (défaut `./uploads`) ;
  - `postgres` : table `StoredMedia` (octets en base, sauvegarde incluse dans le dump) ;
  - `dual` : les deux.
- Photos de profil : `POST /api/v1/users/me/photo` (obligatoire à l'inscription), converties en WebP, servies avec `Cache-Control: private, no-store`.
- Les images ne sont servies qu'aux utilisateurs autorisés (contrôle d'accès par groupe ou par utilisateur).

## Stockage et files de travail

- Aucun service externe obligatoire hors PostgreSQL : le worker de notifications tourne dans le processus API.
- Le compteur `RuntimeMetrics` (requêtes, erreurs, durée cumulée, sockets) est interne au processus.
- En production, un seul processus backend détient le worker ; ne pas lancer plusieurs instances backend sans revoir ce point.

## Environnements

| Environnement | Site | PWA | API | Base |
| --- | --- | --- | --- | --- |
| Développement local | Vite `:3000` | Next dev `:3001` | Nest `:3002` | Docker PostgreSQL `:5434` |
| Production (VPS) | Nitro `:3000` derrière Caddy | Next standalone `:3001` derrière Caddy | Nest `dist/main.js` `:3002` derrière Caddy | PostgreSQL locale `:5432` |

La procédure de production est décrite dans [DEPLOIEMENT.md](DEPLOIEMENT.md).
