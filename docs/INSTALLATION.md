# Installation et configuration locale

Cette page explique comment installer et lancer Team Chtaw sur un poste de développement.

## Prérequis

| Outil | Version | Usage |
| --- | --- | --- |
| Node.js | 22.13+ ou 24 LTS | Backend, PWA, site |
| npm | fourni avec Node.js | Dépendances et scripts |
| Docker Desktop | moteur Linux | PostgreSQL 17 local (port `5434`) |
| Git | récent | Clonage du dépôt |

Ports locaux : `5434` (PostgreSQL), `3002` (API), `3001` (PWA), `3000` (site).

> Utilisez toujours `127.0.0.1` (et non `localhost`) pour la PWA et l'API : les cookies de session doivent rester sur la même origine.

## 1. Cloner le dépôt

```powershell
git clone https://github.com/teamchtaw-byte/teamchtaw-application.git
cd teamchtaw-application
```

## 2. Lancement automatique sous Windows

1. Démarrer Docker Desktop et attendre que le moteur soit prêt.
2. Double-cliquer sur `lancer-team-chtaw.bat`.

Le lanceur :

- vérifie Node.js, npm et Docker ;
- installe les dépendances des trois applications si nécessaire ;
- crée `chtaw-team-backend/.env` via `node scripts/setup-local.mjs` s'il n'existe pas, puis l'ouvre dans le Bloc-notes pour saisir `SEED_ADMIN_EMAIL` et `SEED_ADMIN_PASSWORD` ;
- démarre PostgreSQL, applique les migrations et crée le compte administrateur si les identifiants de seed sont renseignés ;
- copie les fichiers `.env.example` vers `.env.local` (site et PWA) s'ils manquent ;
- ouvre trois fenêtres : backend, PWA, site, puis les adresses `http://127.0.0.1:3000/` et `http://127.0.0.1:3001/`.

Le lanceur ne contient aucun identifiant et n'utilise aucun fichier privé extérieur au dépôt.

## 3. Installation manuelle

Les commandes ci-dessous sont pour PowerShell sous Windows. Sous macOS ou Linux, utilisez `npm` au lieu de `npm.cmd` et `cp` au lieu de `Copy-Item`.

### 3.1 Backend (terminal 1)

```powershell
cd chtaw-team-backend
npm.cmd ci
node scripts/setup-local.mjs
npm.cmd run prisma:generate
docker compose -p team-chtaw-partage-local up -d --wait postgres
npm.cmd run db:migrate
```

`setup-local.mjs` crée un fichier `.env` privé (mode 600) à partir de `.env.example` : il remplace le mot de passe PostgreSQL par une valeur aléatoire et génère deux secrets JWT aléatoires. Il ne remplace jamais un `.env` existant.

Renseignez ensuite dans `chtaw-team-backend/.env` :

```dotenv
SEED_ADMIN_EMAIL=votre-email@exemple.tn
SEED_ADMIN_PASSWORD=un-mot-de-passe-de-16-a-128-caracteres
SEED_ADMIN_FIRST_NAME=Prénom
SEED_ADMIN_LAST_NAME=Nom
```

Puis créez le compte administrateur et démarrez l'API :

```powershell
npm.cmd run db:seed
npm.cmd run dev
```

- API : `http://127.0.0.1:3002/api/v1`
- Swagger : `http://127.0.0.1:3002/docs`
- Santé : `http://127.0.0.1:3002/api/v1/health`

Le seed crée le groupe « Team Chtaw — Général » s'il manque, crée l'administrateur s'il manque (mot de passe haché Argon2id), l'ajoute à tous les groupes avec les autres comptes approuvés. Il refuse de promouvoir un compte existant qui n'est pas déjà `ADMIN`. Il ne réinitialise pas un administrateur existant.

### 3.2 PWA (terminal 2)

Depuis la racine du dépôt :

```powershell
cd chtaw-team-pwa
npm.cmd ci
Copy-Item .env.example .env.local
npm.cmd run dev
```

Ouvrir `http://127.0.0.1:3001`. Par défaut, `.env.example` pointe vers l'API locale :

```dotenv
NEXT_PUBLIC_API_URL=http://127.0.0.1:3002/api/v1
NEXT_PUBLIC_SOCKET_URL=http://127.0.0.1:3002
NEXT_PUBLIC_AUTH_PROVIDER=legacy
```

### 3.3 Site vitrine (terminal 3)

Depuis la racine du dépôt :

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
npm.cmd run dev -- --host 127.0.0.1
```

Ouvrir l'URL affichée par Vite, normalement `http://127.0.0.1:3000`.

## 4. Variables d'environnement

### Backend — `chtaw-team-backend/.env`

Validation au démarrage (`src/config/environment.ts`) : le backend refuse de démarrer si une variable obligatoire manque ou si une valeur est invalide.

| Variable | Obligatoire | Défaut | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | non | `development` | `development`, `test` ou `production` |
| `HOST` | non | `127.0.0.1` | Adresse d'écoute |
| `PORT` | non | `3002` | Port d'écoute |
| `DATABASE_URL` | oui | — | URL PostgreSQL (`postgresql://…`) |
| `DATABASE_DIRECT_URL` | non | `DATABASE_URL` | URL directe pour les migrations Prisma |
| `JWT_ACCESS_SECRET` | oui | — | Secret du jeton d'accès, 48 caractères minimum |
| `JWT_REFRESH_SECRET` | oui | — | Secret du jeton de rafraîchissement, 48 caractères minimum, différent du premier |
| `ACCESS_TTL_SECONDS` | non | `900` | Durée du jeton d'accès (60 à 3600) |
| `REFRESH_TTL_SECONDS` | non | `604800` | Durée de la session (3600 à 2592000) |
| `CORS_ORIGINS` | oui | — | Origines exactes séparées par des virgules ; HTTPS obligatoire en production |
| `REFRESH_COOKIE_SAMESITE` | non | `lax` | `lax`, `strict` ou `none` (`none` exige la production HTTPS) |
| `AUTH_PROVIDER` | non | `legacy` | `legacy` (mot de passe local) ou `firebase` |
| `FIREBASE_PROJECT_ID` | si Firebase | — | Projet Firebase |
| `FIREBASE_CLIENT_EMAIL` | si Firebase | — | Compte de service Firebase |
| `FIREBASE_PRIVATE_KEY` | si Firebase | — | Clé privée du compte de service (`\n` échappés) |
| `FIREBASE_WEB_API_KEY` | si Firebase | — | Clé API web Firebase (vérification côté backend) |
| `UPLOAD_DIR` | non | `./uploads` | Dossier des médias si `MEDIA_STORAGE=local` |
| `MEDIA_STORAGE` | non | `local` | `local`, `postgres` ou `dual` |
| `MEDIA_MAX_TOTAL_BYTES` | non | `104857600` | Budget total des médias locaux (1 Mio à 500 Mio) |
| `UPLOAD_MAX_BYTES` | non | `5242880` | Taille maximale d'une photo (1 Kio à 10 Mio) |
| `SWAGGER_ENABLED` | non | `true` en dev, `false` en production | Active `/docs` |
| `TRUSTED_PROXY_IPS` | non en local, **oui derrière un proxy (production)** | vide | Adresses IP des proxies de confiance (ex. `127.0.0.1` pour Caddy). **Si elle est vide derrière Caddy, tous les utilisateurs partagent la même adresse IP côté API : les limites de débit (5 inscriptions et 5 connexions par minute, 120 requêtes par minute) s'appliquent alors à tout le site et non à chaque élève, et des inscriptions échouent en `429`.** |
| `CONTACT_TRUSTED_PROXY_IPS` | non | vide | Proxies de confiance pour l'IP du formulaire de contact |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | non | vide | Configuration Web Push ; les trois vont ensemble. `VAPID_SUBJECT` est une URL `mailto:` ou `https://` |
| `PUSH_ALLOWED_ORIGINS` | non | vide | Origines HTTPS autorisées pour les abonnements Push |
| `NOTIFICATION_TIMEZONE` | non | `Africa/Tunis` | Fuseau pour les rappels et affichages |
| `ACCOUNT_ACTION_ORIGIN` | non | — | Origine des liens d'action envoyés par e-mail |
| `RESEND_API_KEY`, `ACCOUNT_EMAIL_FROM` | non | — | Envoi d'e-mails via Resend |
| `POSTGRES_PASSWORD` | local | — | Utilisé par `docker-compose.yml` (doit correspondre à `DATABASE_URL`) |
| `SEED_ADMIN_EMAIL` | seed | — | E-mail du compte administrateur initial |
| `SEED_ADMIN_PASSWORD` | seed | — | Mot de passe du compte initial, 16 à 128 caractères |
| `SEED_ADMIN_FIRST_NAME`, `SEED_ADMIN_LAST_NAME` | non | `Admin`, `Chtaw` | Nom du compte initial |
| `TEST_DATABASE_URL` | non | — | Réservé aux outils de test |

À noter :

- en production, toutes les origines de `CORS_ORIGINS` doivent commencer par `https://` ;
- les clés Firebase (`FIREBASE_*`) restent uniquement dans le `.env` du backend, jamais dans la PWA ;
- ne mettez jamais `JWT_*` ni `FIREBASE_PRIVATE_KEY` dans une variable préfixée `NEXT_PUBLIC_` ou `VITE_`.

### PWA — `chtaw-team-pwa/.env.local`

Variables intégrées au moment du build (un redémarrage du serveur de développement ou une nouvelle construction est nécessaire après un changement).

| Variable | Défaut | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:3002/api/v1` en dev ; `/api/v1` en production si vide | Base de l'API REST |
| `NEXT_PUBLIC_SOCKET_URL` | — | Origine de Socket.IO, par exemple `http://127.0.0.1:3002` ou `https://api.teamchtaw.com` |
| `NEXT_PUBLIC_AUTH_PROVIDER` | `legacy` | Doit correspondre à `AUTH_PROVIDER` du backend (`legacy` ou `firebase`) |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | — | Configuration web Firebase (si `firebase`) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | — | Configuration web Firebase (si `firebase`) |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | — | Configuration web Firebase (si `firebase`) |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | — | Configuration web Firebase (si `firebase`) |

Variables de construction uniquement (pas dans `.env.local` en général) :

| Variable | Effet |
| --- | --- |
| `CHTAW_LOCAL_BUILD=1` | Autorise un build de production avec des URL HTTP locales (`127.0.0.1`) |
| `CHTAW_STANDALONE=1` | Produit le serveur autonome `.next/standalone/server.js` |
| `BACKEND_URL` | Active la réécriture `/api/v1/*` vers cette origine HTTPS (proxy même origine, cookies de rafraîchissement de première partie) |

### Site vitrine — `.env.local`

| Variable | Exemple | Description |
| --- | --- | --- |
| `VITE_SITE_URL` | `http://127.0.0.1:3000` | URL canonique du site (SEO) |
| `VITE_PWA_URL` | `http://127.0.0.1:3001/install` | Lien d'installation de la PWA |
| `VITE_CONTACT_API_URL` | `http://127.0.0.1:3002/api/v1/contact` | Endpoint du formulaire de contact |
| `VITE_CONTACT_EMAIL` | facultatif | Adresse e-mail affichée de contact |

Les variables `VITE_*` sont publiques dans le navigateur.

## 5. Utiliser Firebase Authentication (option)

Le mode par défaut (`legacy`) n'a besoin d'aucun service externe. Pour utiliser Firebase :

1. Créer un projet Firebase (console Firebase) et activer le fournisseur **E-mail/Mot de passe** dans Authentication.
2. Ajouter une application Web au projet et récupérer `apiKey`, `authDomain`, `projectId`, `appId`.
3. Dans **Paramètres du projet → Comptes de service**, générer une clé privée JSON.
4. Dans Authentication → **Paramètres → Domaines autorisés**, ajouter le domaine de la PWA (`app.teamchtaw.com` en production, `127.0.0.1` en local).
5. Renseigner le backend (`chtaw-team-backend/.env`) :

```dotenv
AUTH_PROVIDER=firebase
FIREBASE_PROJECT_ID=…
FIREBASE_CLIENT_EMAIL=…
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n…\n-----END PRIVATE KEY-----\n"
FIREBASE_WEB_API_KEY=…
```

6. Renseigner la PWA (`chtaw-team-pwa/.env.local`) :

```dotenv
NEXT_PUBLIC_AUTH_PROVIDER=firebase
NEXT_PUBLIC_FIREBASE_API_KEY=…
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=…firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=…
NEXT_PUBLIC_FIREBASE_APP_ID=…
```

7. Pour l'envoi du **code de vérification à 6 chiffres** (l'élève saisit un code reçu par e-mail, aucun lien), ajouter dans la configuration du backend `RESEND_API_KEY` et `ACCOUNT_EMAIL_FROM` (adresse d'un domaine vérifié chez Resend). Sans eux, l'envoi du code échoue en production et les élèves ne peuvent pas confirmer leur adresse. Appliquer aussi la migration `20261228100000_email_verification_codes` (`prisma migrate deploy`).
8. Redémarrer le backend et reconstruire la PWA.

Le SDK web Firebase ne peut pas se connecter depuis une origine absente des domaines autorisés. La clé de service (`FIREBASE_PRIVATE_KEY`) ne doit jamais être placée dans la PWA ni dans une variable `NEXT_PUBLIC_*`.

## 6. Construire pour la production (sur votre poste)

```powershell
# Backend
cd chtaw-team-backend
npm.cmd run prisma:generate
npm.cmd run build
npm.cmd start

# PWA (URL HTTPS obligatoires en production)
cd ..\chtaw-team-pwa
$env:CHTAW_STANDALONE="1"
npm.cmd run build
node .next/standalone/server.js

# Site vitrine
cd ..
npm.cmd run build
npm.cmd start
```

Pour tester localement un build de production de la PWA avec des URL HTTP :

```powershell
cd chtaw-team-pwa
$env:CHTAW_LOCAL_BUILD="1"
npm.cmd run build
$env:CHTAW_LOCAL_BUILD="1"
npm.cmd start
```

Sans `CHTAW_LOCAL_BUILD=1`, un build de production refuse les URL `http://`, `localhost` et `127.0.0.1`. Le détail du build serveur est dans [DEPLOIEMENT.md](DEPLOIEMENT.md).

## 7. Arrêter et conserver les données

- Arrêter chaque serveur avec `Ctrl+C`.
- Arrêter PostgreSQL sans supprimer les données :

```powershell
cd chtaw-team-backend
docker compose -p team-chtaw-partage-local stop postgres
```

- Ne lancez pas `docker compose down -v` sauf si vous voulez effacer la base locale. Le volume Docker contient vos données de développement.

## 8. Dépannage

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| Le backend refuse de démarrer : `Missing configuration: …` | Variable absente du `.env` | Compléter le `.env` (voir tableau ci-dessus) |
| `JWT secrets must be different and at least 48 characters` | Secrets JWT trop courts ou identiques | Relancer `node scripts/setup-local.mjs` dans un dossier sans `.env`, ou générer de nouveaux secrets |
| `CORS_ORIGINS must contain exact HTTP origins` | Origine avec un chemin ou une barre finale | Utiliser uniquement `http://127.0.0.1:3001,http://127.0.0.1:3000` |
| La connexion échoue après un appel réussi | Origine différente entre PWA et API | Ouvrir la PWA via `http://127.0.0.1:3001` et l'API via `127.0.0.1:3002` |
| `Port 5434 already in use` | PostgreSQL local déjà lancé | Arrêter l'autre instance ou changer le port dans `docker-compose.yml` et `DATABASE_URL` |
| `db:seed` refuse : `Refusing to promote an existing public account` | L'e-mail de seed appartient à un compte non administrateur | Utiliser une autre adresse `SEED_ADMIN_EMAIL` |
| `/docs` renvoie 404 | `SWAGGER_ENABLED=false` | Mettre `SWAGGER_ENABLED=true` dans le `.env` de développement |
| La PWA affiche « Connexion au serveur impossible » | API non démarrée ou mauvaise URL | Vérifier `NEXT_PUBLIC_API_URL` et `http://127.0.0.1:3002/api/v1/health` |
| Le build PWA échoue : `Production API and Socket URLs must use public HTTPS` | URL HTTP locale en build de production | Utiliser HTTPS, ou `CHTAW_LOCAL_BUILD=1` pour un test local |
