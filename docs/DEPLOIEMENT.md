# Déploiement en production

Ce document décrit l'exploitation de Team Chtaw sur le VPS (Contabo, Linux, sans Docker) : architecture des services, construction des applications, mise à jour d'une version, sauvegarde et retour arrière.

> Les adresses et chemins ci-dessous décrivent l'installation de production actuelle (hébergement natif). Les scripts historiques `deployment/native` ne sont pas versionnés dans ce dépôt ; la procédure manuelle ci-dessous est la référence.

## 1. Topologie de production

| Nom | Valeur |
| --- | --- |
| Site public | `https://teamchtaw.com` (et `www.teamchtaw.com` → redirection vers `teamchtaw.com`) |
| Application (PWA) | `https://app.teamchtaw.com` |
| API | `https://api.teamchtaw.com` (et `https://app.teamchtaw.com/api/*` transmis à l'API) |
| Proxy HTTPS | Caddy (certificats Let's Encrypt automatiques) |
| Base de données | PostgreSQL locale, `127.0.0.1:5432`, base `chtaw` |
| Runtime Node.js | `/opt/chtaw-native/node/current/bin` (Node 24) |
| Accès | SSH administrateur uniquement ; pare-feu UFW avec limitation des tentatives SSH |

Services systemd :

| Service | Rôle | Port local | Utilisateur |
| --- | --- | --- | --- |
| `chtaw-backend` | API NestJS (`current/chtaw-team-backend/dist/main.js`) | `3002` | `chtaw-backend` |
| `chtaw-pwa` | PWA Next.js autonome (`current/chtaw-team-pwa/.next/standalone/server.js`) | `3001` | `chtaw-pwa` |
| `chtaw-showcase` | Site vitrine Nitro (`current/.output/server/index.mjs`) | `3000` | `chtaw-showcase` |
| `postgresql@18-main` | PostgreSQL 18 | `5432` | `postgres` |
| `caddy` | Reverse proxy HTTPS | `443` / `80` | `caddy` |

Caddy (fichier `/etc/caddy/Caddyfile`) :

- `teamchtaw.com` → `127.0.0.1:3000` ;
- `app.teamchtaw.com` → `127.0.0.1:3001` avec `/api/*` → `127.0.0.1:3002` ;
- `api.teamchtaw.com` → `127.0.0.1:3002`.

Les trois services reçoivent leurs variables d'environnement par systemd (`LoadCredential=runtime.json:/etc/chtaw-native/runtime.json`) via `/opt/chtaw-native/lib/runtime.cjs`. Ce fichier contient les secrets (chaîne `DATABASE_URL`, secrets JWT, compte de service Firebase, clés VAPID, origines CORS). Il est lisible par root uniquement : ne jamais l'afficher dans un terminal ou un journal.

## 2. Arborescence sur le serveur

```text
/opt/chtaw-native/
├── node/current/                  Node.js d'exécution
├── lib/runtime.cjs                Charge les secrets et démarre les services
├── lib/ops.cjs                    Outillage d'exploitation (migrations, rôles, permissions)
├── releases/
│   ├── <sha-git-1>/               Release immuable (une par commit déployé)
│   └── <sha-git-2>/
├── current -> releases/<sha>      Release active
└── previous -> releases/<sha>     Release précédente (retour arrière)

/etc/chtaw-native/
├── runtime.json                   Variables d'exécution et secrets (root, 600)
└── config.json                    Configuration de l'outillage (rôles SQL, migrations) (root, 600)

/var/lib/chtaw-build/              Dossier de construction (utilisateur chtaw-build)
/var/backups/chtaw-native/         Sauvegardes manuelles et compteurs de contrôle
```

Chaque release contient le dépôt cloné et construit :

```text
releases/<sha>/
├── .output/server/index.mjs       Site (Nitro)
├── .output/public/                Ressources du site
├── chtaw-team-backend/dist/main.js
├── chtaw-team-backend/node_modules/…
├── chtaw-team-pwa/.next/standalone/server.js
├── chtaw-team-pwa/.next/standalone/.next/static/
├── chtaw-team-pwa/.next/standalone/public/
└── chtaw-team-pwa/.next/static/   (copie de référence)
```

Les fichiers de la release appartiennent à `root:root` et ne sont pas modifiables par les utilisateurs de service. Seul le dossier de cache `.next/standalone/.next/cache` appartient à `chtaw-pwa`.

## 3. Construire une release

La construction se fait avec l'utilisateur non privilégié `chtaw-build`, dans `/var/lib/chtaw-build/`, jamais avec root.

```bash
# 1. Cloner le commit à déployer
install -d -o chtaw-build -g chtaw-build /var/lib/chtaw-build/repo-<date>
git clone https://github.com/teamchtaw-byte/teamchtaw-application.git /var/lib/chtaw-build/repo-<date>/source
cd /var/lib/chtaw-build/repo-<date>/source
git checkout <sha-git>
git rev-parse HEAD   # doit afficher le sha attendu
```

```bash
# 2. Backend
export PATH=/opt/chtaw-native/node/current/bin:$PATH
cd chtaw-team-backend
npm ci --legacy-peer-deps --no-audit --no-fund
node scripts/safe-command.mjs backend:prisma-generate
node scripts/safe-command.mjs backend:build
# Attendu : dist/main.js
```

```bash
# 3. Site vitrine (depuis la racine du dépôt)
npm ci --no-audit --no-fund
env -i PATH="$PATH" HOME="$HOME" CI=1 NODE_ENV=production NITRO_PRESET=node \
  VITE_PWA_URL=https://app.teamchtaw.com/install \
  VITE_CONTACT_API_URL=https://api.teamchtaw.com/api/v1/contact \
  node node_modules/vite/bin/vite.js build
# Attendu : .output/server/index.mjs et .output/public/
```

```bash
# 4. PWA (depuis chtaw-team-pwa/)
cd chtaw-team-pwa
npm ci --no-audit --no-fund
env -i PATH="$PATH" HOME="$HOME" CI=1 NODE_ENV=production CHTAW_STANDALONE=1 \
  NEXT_PUBLIC_AUTH_PROVIDER=firebase \
  NEXT_PUBLIC_SOCKET_URL=https://api.teamchtaw.com \
  NEXT_PUBLIC_FIREBASE_API_KEY=… \
  NEXT_PUBLIC_FIREBASE_PROJECT_ID=… \
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=… \
  NEXT_PUBLIC_FIREBASE_APP_ID=… \
  node node_modules/next/dist/bin/next build
cp -a public .next/standalone/public
mkdir -p .next/standalone/.next
cp -a .next/static .next/standalone/.next/static
# Attendu : .next/standalone/server.js
```

Points d'attention :

- **PWA** : les valeurs `NEXT_PUBLIC_*` sont figées dans le build. Il faut reconstruire la PWA si l'URL de l'API, l'URL Socket.IO, le fournisseur d'authentification ou la configuration Firebase changent. Ne pas définir `NEXT_PUBLIC_API_URL` laisse le client appeler `/api/v1` sur le même domaine ; Caddy transmet alors `/api/*` à l'API (`https://app.teamchtaw.com/api/v1`). Sinon, définir `NEXT_PUBLIC_API_URL=https://api.teamchtaw.com/api/v1`.
- **Firebase** : seules les valeurs publiques web vont dans le build. La clé de service reste dans la configuration du serveur.
- **Site** : `VITE_PWA_URL` et `VITE_CONTACT_API_URL` doivent pointer vers les URL publiques HTTPS.
- **Backend** : `safe-command.mjs` construit avec un environnement synthétique (aucun secret réel n'est injecté pendant la compilation).
- Les trois applications doivent être reconstruites à chaque release pour rester alignées sur le même commit.

## 4. Sauvegarde obligatoire avant déploiement

Avant toute mise à jour :

```bash
SNAP=/var/backups/chtaw-native/manuel-$(date +%Y%m%d)
mkdir -p "$SNAP" && chmod 700 "$SNAP"
runuser -u postgres -- pg_dump -Fc -d chtaw -f "$SNAP/chtaw-avant.dump"
sha256sum "$SNAP/chtaw-avant.dump" > "$SNAP/chtaw-avant.dump.sha256"
pg_restore --list "$SNAP/chtaw-avant.dump" | grep -c "TABLE DATA"

# Compteurs de contrôle avant déploiement
runuser -u postgres -- psql -d chtaw -Atc "SELECT 'User='||count(*) FROM \"User\" UNION ALL SELECT 'Message='||count(*) FROM \"Message\" UNION ALL SELECT 'Poll='||count(*) FROM \"Poll\" UNION ALL SELECT 'PollVote='||count(*) FROM \"PollVote\" UNION ALL SELECT 'Group='||count(*) FROM \"Group\" UNION ALL SELECT 'GroupMember='||count(*) FROM \"GroupMember\" UNION ALL SELECT 'Notification='||count(*) FROM \"Notification\" UNION ALL SELECT 'RefreshSession='||count(*) FROM \"RefreshSession\" UNION ALL SELECT 'Establishment='||count(*) FROM \"Establishment\";" > "$SNAP/compteurs-avant.txt"

readlink -f /opt/chtaw-native/current > "$SNAP/release-avant.txt"
```

Vérifier aussi l'espace disque (`df -h /`) et l'état des services (`systemctl is-active chtaw-backend chtaw-pwa chtaw-showcase postgresql@18-main caddy`).

Ne jamais continuer si la sauvegarde est vide ou si le dump ne contient pas de sections `TABLE DATA`.

## 5. Installer la release

```bash
SRC=/var/lib/chtaw-build/repo-<date>/source
SHA=$(git -C "$SRC" rev-parse HEAD)
TARGET=/opt/chtaw-native/releases/$SHA
test ! -e "$TARGET"          # ne jamais écraser une release existante

install -d -m 0755 "$TARGET"
tar -C "$SRC" --exclude=.git -cf - . | tar -C "$TARGET" -xf - --no-same-owner
mkdir -p "$TARGET/chtaw-team-pwa/.next/standalone/.next/cache"

# Si la release active contient l'outillage d'exploitation, le recopier
if [ -d /opt/chtaw-native/current/deployment ]; then
  cp -a /opt/chtaw-native/current/deployment "$TARGET/deployment"
fi

chown -hR root:root "$TARGET"
chmod -R u+rwX,go+rX,go-w "$TARGET"
chown chtaw-pwa:chtaw-pwa "$TARGET/chtaw-team-pwa/.next/standalone/.next/cache"

# Vérifier les artefacts
for f in chtaw-team-backend/dist/main.js chtaw-team-pwa/.next/standalone/server.js .output/server/index.mjs; do
  test -s "$TARGET/$f" || { echo "MANQUANT: $f"; exit 1; }
done
```

## 6. Migrations de base de données

Vérifier d'abord l'état, en lecture seule, avec l'URL de migration (rôle `chtaw_owner`) :

```bash
cd /opt/chtaw-native/releases/<sha>/chtaw-team-backend
DATABASE_URL="postgresql://chtaw_owner:…@127.0.0.1:5432/chtaw" \
DATABASE_DIRECT_URL="postgresql://chtaw_owner:…@127.0.0.1:5432/chtaw" \
node node_modules/prisma/build/index.js migrate status \
  --schema prisma/schema.prisma --config prisma.config.ts
```

- Si la sortie indique **« Database schema is up to date! »** : ne rien exécuter. C'est le cas quand le dépôt et la base ont déjà les mêmes migrations.
- S'il reste des migrations en attente : les appliquer avec l'outillage d'exploitation (`node /opt/chtaw-native/lib/ops.cjs migrate /etc/chtaw-native/config.json <release>`), ou avec `prisma migrate deploy` en rôle `chtaw_owner`. `migrate deploy` applique uniquement les migrations non enregistrées dans `_prisma_migrations` ; il ne supprime aucune donnée.
- Ne jamais exécuter `prisma migrate reset`, `prisma db push --force-reset`, ni supprimer un volume ou une base.
- Ne jamais modifier une migration déjà appliquée (le contrôle de checksum Prisma échouerait).
- Après toute migration, vérifier que le rôle applicatif `chtaw_app` conserve ses droits (l'outillage `ops.cjs` les rétablit via sa phase de permissions).

## 7. Basculer et redémarrer

```bash
BASE=/opt/chtaw-native
NEW=/opt/chtaw-native/releases/<sha>
OLD=$(readlink -f "$BASE/current")
test "$OLD" != "$NEW"

# Ancienne release devenue « previous » (remplacement atomique du lien)
ln -sfn "$OLD" "$BASE/previous.next" && mv -Tf "$BASE/previous.next" "$BASE/previous"
# Nouvelle release active
ln -sfn "$NEW" "$BASE/current.next" && mv -Tf "$BASE/current.next" "$BASE/current"

systemctl restart chtaw-backend chtaw-pwa chtaw-showcase
```

Attendre et vérifier la santé locale :

```bash
for i in $(seq 1 40); do
  b=$(curl -s -m 3 -o /dev/null -w "%{http_code}" http://127.0.0.1:3002/api/v1/health || true)
  p=$(curl -s -m 3 -o /dev/null -w "%{http_code}" http://127.0.0.1:3001/install || true)
  s=$(curl -s -m 3 -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/ || true)
  [ "$b$p$s" = "200200200" ] && break
  sleep 2
done
echo "backend=$b pwa=$p site=$s"
systemctl is-active chtaw-backend chtaw-pwa chtaw-showcase
```

## 8. Vérifications après déploiement

1. **Pages et API publiques** :
   - `https://teamchtaw.com/` → 200 ;
   - `https://www.teamchtaw.com/` → 301 vers `https://teamchtaw.com/` ;
   - `https://app.teamchtaw.com/install` et `/login` → 200 ;
   - `https://api.teamchtaw.com/api/v1/health` et `https://app.teamchtaw.com/api/v1/health` → 200 `{"status":"ok"}` ;
   - `https://api.teamchtaw.com/api/v1/auth/me` et `/api/v1/notifications` sans jeton → 401.
2. **Configuration embarquée dans la PWA** : récupérer les fichiers JavaScript de `/login` et vérifier qu'ils contiennent le projet Firebase attendu et aucune URL locale (`127.0.0.1:3002`, `example.invalid`).
3. **Connexion** : `POST /api/v1/auth/login` avec des identifiants fictifs doit renvoyer 401 avec un message d'échec d'authentification (et non une erreur 500). Un test de connexion réelle avec un compte de production doit être fait par un administrateur depuis `https://app.teamchtaw.com`.
4. **Journaux** : `journalctl -u chtaw-backend -u chtaw-pwa -u chtaw-showcase --since "10 min ago" -p warning --no-pager`. Ignorer la ligne `Failed with result 'exit-code'` / `status=143` qui correspond à l'arrêt normal de l'ancien processus pendant `restart`.
5. **Compteurs de base** : refaire la requête de comptage et comparer avec `compteurs-avant.txt`. Tous les compteurs doivent être égaux. Une nouvelle ligne `RefreshSession` peut apparaître si un membre se connecte pendant l'opération.
6. **Nettoyage** : supprimer le dossier de construction temporaire (`/var/lib/chtaw-build/repo-<date>`) et les fichiers temporaires contenant des secrets. Conserver les sauvegardes.

## 9. Retour arrière

Si un contrôle échoue après la bascule :

```bash
BASE=/opt/chtaw-native
PREV=$(readlink -f "$BASE/previous")
ln -sfn "$PREV" "$BASE/current.next" && mv -Tf "$BASE/current.next" "$BASE/current"
systemctl restart chtaw-backend chtaw-pwa chtaw-showcase
# puis refaire les vérifications du chapitre 8
```

- Le retour arrière du code est immédiat (lien symbolique + redémarrage).
- Si une migration a été appliquée et que l'ancien code ne la supporte pas, restaurer la sauvegarde `chtaw-avant.dump` dans une base de contrôle avant toute décision (voir [BASE-DE-DONNEES.md](BASE-DE-DONNEES.md)).
- Ne supprimer l'ancienne release qu'après plusieurs jours de fonctionnement stable.

## 10. Mises à jour courantes

1. Développer et tester en local sur une branche, puis pousser sur GitHub (`main` ou branche de travail).
2. Sur le serveur : sauvegarde (chapitre 4), clone du commit, construction (chapitre 3), installation (chapitre 5).
3. Migrations : vérifier l'état (chapitre 6), appliquer seulement si nécessaire.
4. Bascule, redémarrage, vérifications (chapitres 7 et 8).
5. En cas de problème : retour arrière (chapitre 9).

Le serveur ne récupère pas automatiquement les changements de GitHub : chaque mise à jour est une opération d'exploitation explicite.
