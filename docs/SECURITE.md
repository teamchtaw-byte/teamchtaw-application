# Sécurité

Cette page résume les mécanismes de sécurité en place et les règles à respecter.

## Authentification et sessions

- **Mots de passe (`legacy`)** : hachés avec Argon2id (mémoire 64 Mio, 3 itérations), jamais stockés ni journalisés en clair. 12 caractères minimum à l'inscription (16 à 128 pour le compte de seed).
- **Firebase (`firebase`)** : le jeton d'identité Firebase est vérifié côté backend par Firebase Admin (`verifyIdToken`). Le backend émet ensuite ses propres jetons, comme en mode `legacy`.
- **Jeton d'accès** : JWT signé avec `JWT_ACCESS_SECRET`, durée 900 s par défaut (`ACCESS_TTL_SECONDS`, 60 à 3600). Les secrets JWT doivent faire au moins 48 caractères et être différents.
- **Jeton de rafraîchissement** : aléatoire, stocké haché en base (`RefreshSession.tokenHash`), rotation à chaque rafraîchissement (`rotation`), durée 7 jours par défaut (`REFRESH_TTL_SECONDS`). En cas de réutilisation d'un jeton déjà tourné, la session est révoquée.
- **Cookie de navigateur** : cookie `HttpOnly` nommé `__Secure-chtaw_refresh` en production (`chtaw_refresh` en développement), chemin `/api/v1/auth`, `SameSite` configurable (`lax` par défaut ; `none` exige la production HTTPS), `Secure` en production. Émis uniquement quand la requête porte `X-Session-Transport: cookie`. Les routes qui lisent ou effacent le cookie vérifient l'en-tête `Origin`.
- **Déconnexion** : révoque la session en base et déconnecte les sockets de cette session (`session:revoked`).
- **Mots de passe oubliés / invitations** : jetons à usage unique stockés hachés (`AccountLink`), valables 1 heure, transmis dans le fragment d'URL.
- **Anti-énumération** : les réponses de connexion et de mot de passe oublié ne révèlent pas l'existence d'un compte.

## Autorisation

- Gardes globales dans l'ordre : `JwtGuard` puis `PermissionsGuard` (voir `chtaw-team-backend/src/auth/security.ts`).
- Un compte doit être `APPROVED` et avoir `emailVerified != false` pour toutes les routes, sauf `@Public()` et `@AllowUnapproved()`.
- `@Admin()` : rôle `ADMIN` uniquement. `@Organizer()` : `ADMIN` ou `COLLABORATOR`.
- **Groupes** : chaque lecture ou écriture (messages, médias, sondages) passe par `AccessService` qui vérifie l'appartenance au groupe ou le rôle.
- **Sondages** : la confidentialité est appliquée par `PollPrivacyInterceptor` et `pollAudiencePayload` ; les résultats et votes sont filtrés selon l'audience.
- **Visibilité** : l'intercepteur `VisibilityInterceptor` filtre les données renvoyées.
- **Contrôles de cohérence en base** : transactions Prisma, verrous consultatifs PostgreSQL (`pg_advisory_xact_lock`), contraintes d'unicité et versions incrémentales sur les présences et corrections.

## HTTP et API

- **Helmet** : en-têtes de sécurité standard côté API.
- **CORS** : liste blanche stricte (`CORS_ORIGINS`, origines exactes, HTTPS obligatoire en production), avec identifiants autorisés. Les requêtes sans en-tête `Origin` sont acceptées (outils serveur).
- **Corps des requêtes** : limite 32 Ko (`json` et `urlencoded`), validation stricte (`class-validator` / `class-transformer`, `whitelist`, rejet des champs inconnus), filtres d'exception uniformes.
- **Limites de débit** : 120 requêtes/minute par défaut ; 5/minute pour inscription et connexion ; 10/minute pour le rafraîchissement ; 3/15 minutes par IP pour le formulaire de contact ; 10/minute pour la photo de profil.
- **Proxies de confiance** : `TRUSTED_PROXY_IPS` et `CONTACT_TRUSTED_PROXY_IPS` limitent les adresses IP dont les en-têtes `X-Forwarded-For` sont acceptés (Caddy sur `127.0.0.1` en production).
- **Socket.IO** : origines limitées à `CORS_ORIGINS`, jeton d'accès obligatoire dans `handshake.auth.token`, vérification du jeton à chaque paquet, 60 paquets/minute, tampon 16 Ko, déconnexion à l'expiration du jeton, salles de groupe contrôlées.
- **Swagger** : désactivé en production par défaut (`SWAGGER_ENABLED=false`).

## Téléversements et médias

- **Validation** : images limitées à 25 M de pixels, formats `jpeg`, `png`, `webp`, `gif`, conversion obligatoire en WebP qualité 85 avec `sharp`.
- **Tailles** : 5 Mio par photo par défaut (`UPLOAD_MAX_BYTES`), 5 Mo pour les photos de profil et les images de groupe, budget total `MEDIA_MAX_TOTAL_BYTES` pour le stockage local.
- **Service** : les fichiers sont servis avec `Content-Disposition: inline`, `X-Content-Type-Options: nosniff` et un type MIME imposé ; les photos de profil et médias privés utilisent `Cache-Control: private, no-store`.
- **Stockage** : `MEDIA_STORAGE` en `postgres` ou `dual` conserve les médias en base (sauvegardes incluses) ; `local` utilise `UPLOAD_DIR` (à sauvegarder séparément).
- **Contrôle d'accès** : chaque image est servie après vérification d'appartenance au groupe ou au propriétaire.

## Formulaire de contact

- Champ piège `website` : doit être vide (`MaxLength(0)`), sinon la demande est rejetée.
- Empreinte SHA-256 de l'IP (`senderHash`) avec verrou transactionnel PostgreSQL pour limiter à 3 demandes par 15 minutes et par IP.
- L'IP provient de l'en-tête proxy uniquement si le proxy figure dans `CONTACT_TRUSTED_PROXY_IPS`.

## PWA et navigateur

- **CSP** générée par `chtaw-team-pwa/next.config.ts` : `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, `form-action 'self'` ; `connect-src` limité à l'origine, aux URL d'API/Socket configurées et aux points de terminaison Firebase quand Firebase est activé ; pas de `unsafe-eval` en production.
- En-têtes complémentaires : `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `poweredByHeader: false`.
- **Jetons** : le jeton d'accès reste en mémoire JavaScript (pas de `localStorage`). Le SDK Firebase utilise `inMemoryPersistence`. Le jeton de rafraîchissement est dans un cookie `HttpOnly`, inaccessible au JavaScript.
- **Service worker** : `public/sw.js` est servi avec `Cache-Control: no-cache, no-store, must-revalidate` pour permettre les mises à jour.
- **Données privées** : les images privées et les réponses API ne sont pas mises en cache par le service worker.

## Secrets et configuration

- Les fichiers `.env`, `.env.local`, `.env.*` (sauf `.env.example`), `*.pem`, `*.key` et `deployment/` sont ignorés par Git.
- Les variables `VITE_*` (site) et `NEXT_PUBLIC_*` (PWA) sont intégrées dans le code livré au navigateur : n'y placez jamais de secret. Seules les valeurs publiques Firebase (clé API web, domaine, ID de projet, ID d'application) y sont admises.
- La clé de service Firebase (`FIREBASE_PRIVATE_KEY`), les secrets JWT, la chaîne `DATABASE_URL` et la clé privée VAPID restent uniquement dans le `.env` du backend ou dans la configuration d'exécution du serveur.
- En production, les secrets sont stockés dans `/etc/chtaw-native/` (droits root uniquement, mode 600) et injectés aux services systemd par `LoadCredential=` ; le processus applicatif tourne avec un utilisateur système dédié (`chtaw-backend`, `chtaw-pwa`, `chtaw-showcase`).
- Règle d'exploitation : ne jamais afficher un secret dans un terminal, un journal ou une capture ; faire tourner les secrets après toute exposition suspecte ; changer les mots de passe par défaut.

## Bonnes pratiques pour les contributeurs

1. Ne committer aucun identifiant, jeton, clé ou fichier de sauvegarde.
2. Utiliser uniquement des données de test fictives dans les tests et les captures.
3. Ne pas contourner les contrôles d'accès existants ; toute nouvelle route doit préciser son accès (`@Public`, `@AllowUnapproved`, `@Organizer`, `@Admin` ou authentifié par défaut).
4. Ne pas relâcher la CSP, le CORS ou les limites de débit sans raison documentée.
5. Signaler toute faille de sécurité en privé aux mainteneurs du dépôt ; ne pas ouvrir d'issue publique avec des détails exploitables.
