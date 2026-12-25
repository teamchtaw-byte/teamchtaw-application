# Base de données

Team Chtaw utilise PostgreSQL. Le schéma est décrit avec Prisma 7 dans `chtaw-team-backend/prisma/schema.prisma` et appliqué par les migrations SQL de `chtaw-team-backend/prisma/migrations/`.

## Configuration

- Développement local : PostgreSQL 17 dans Docker (`chtaw-team-backend/docker-compose.yml`), port `5434`, base `chtaw`.
- Accès Prisma : `@prisma/adapter-pg` avec `pg` (variable `DATABASE_URL`, migrations avec `DATABASE_DIRECT_URL`).
- Configuration Prisma : `chtaw-team-backend/prisma.config.ts`.
- Validation du schéma : `npm run prisma:validate` ; génération du client : `npm run prisma:generate`.

## Domaines et tables

### Identité et accès

| Modèle / table | Rôle |
| --- | --- |
| `User` | Compte : e-mail unique, mot de passe haché (Argon2id), `firebaseUid` unique facultatif, nom, téléphone, bio, établissement, rôle (`ADMIN`, `USER`, `COLLABORATOR`), statut (`PENDING`, `APPROVED`, `REJECTED`), `emailVerified`, `isInvitedAdmin`, `principalAdminId` (administrateurs invités), dates de suspension/bannissement/désactivation |
| `RefreshSession` | Sessions de rafraîchissement : hash du jeton, compteur de rotation, date d'expiration, révocation |
| `AccountLink` | Liens à usage unique (invitation, réinitialisation, activation), hash du jeton, expiration |
| `FirebaseAccountDeletion` | File de suppression différée de l'identité Firebase après suppression d'un compte ; conserve les UID traités |
| `AdmissionDecision` | Historique des décisions d'admission (approbation/refus) par un acteur |

### Communauté

| Modèle / table | Rôle |
| --- | --- |
| `Group` | Groupe : nom, description, couleur, `isGeneral`, image, créateur |
| `GroupMember` | Appartenance `(groupId, userId)` avec date d'adhésion |
| `GroupJoinRequest` | Demande d'adhésion d'un membre à un groupe (statut `PENDING`, `APPROVED`, `REJECTED`) |
| `Message` | Message d'un groupe : type `text`, `photo`, `poll`, `system` ; texte, mentions (`mentionIds`), média, sondage, modération |
| `NotificationEvent` | File d'événements de notification liée à un message |
| `Notification` | Notification d'un utilisateur (titre, corps, type, élément cible, `sourceKey` unique par utilisateur) avec date de lecture et d'expiration |
| `NotificationPreference` | Préférences par utilisateur : notifications activées, messages, sondages, rappels de séance |
| `PushSubscription` | Abonnement Web Push lié à une session (`endpoint`, clés `p256dh`/`auth`, langue) |
| `PushDelivery` | Suivi d'envoi Push par notification et abonnement (statut, tentatives, bail) |
| `ModerationReport` | Signalement d'un message (motif, statut, résolution) |

### Médias

| Modèle / table | Rôle |
| --- | --- |
| `Media` | Média d'un groupe : clé de stockage unique, type MIME, taille, dimensions, téléverseur |
| `StoredMedia` | Contenu binaire des médias quand `MEDIA_STORAGE=postgres` ou `dual` |
| `ProfilePhotoCleanup` | File des anciennes photos de profil à supprimer du stockage |

### Sondages, séances et présences

| Modèle / table | Rôle |
| --- | --- |
| `Poll` | Sondage ou séance : type `ORDINARY` ou `SESSION`, statut `OPEN`/`CLOSED`/`CANCELLED`, question, description, choix unique ou multiple, date de fin, `mandatoryAttendance`, verrouillage/archivage, organisateur (`authorId`) |
| `PollGroup` | Partage d'un sondage dans plusieurs groupes (`pollId`, `groupId`) |
| `PollOption` | Créneau ou option de réponse : libellé, position, capacité, début/fin, validation |
| `PollVote` | Vote d'un utilisateur pour un sondage (unique par `(pollId, userId)`) |
| `PollVoteOption` | Choix d'un vote pour une option, avec statut de présence `NON_VERIFIE`, `PRESENT`, `ABSENT` et version |
| `AttendanceEdit` | Historique des corrections de présence sur un vote |
| `SessionParticipant` | Participants d'une séance, gelés à la publication (`included`, version, absence confirmée, rapport ouvert/résolu) |
| `SessionMark` | Présence d'un participant à un créneau (`NON_VERIFIE`, `PRESENT`, `ABSENT`), avec version |
| `SessionAttendanceEdit` | Journal des actions de présence d'une séance (acteur, action, avant/après, version) |
| `SessionCalendarEntry` | Calendrier personnel : séance d'un utilisateur, créneau choisi, statut (`UPCOMING`, `COMPLETED`, `CANCELLED`) |
| `SessionReminderDelivery` | Rappels de séance programmés et envoyés (type, échéance, statut) |
| `AbsenceState`, `AbsenceAlert` | Compteur d'absences et alertes par membre |
| `OrganizerAbsenceState`, `OrganizerAbsenceAlert` | Compteur et alertes d'absence par membre et par organisateur (génération, confirmation, résolution) |

### Établissements et contact

| Modèle / table | Rôle |
| --- | --- |
| `Establishment` | Établissement (école) : nom unique (insensible à la casse et sans espaces superflus, imposé par migration SQL) |
| `EstablishmentSuggestion` | Suggestion d'établissement proposée par un membre, à approuver ou refuser |
| `ContactRequest` | Demande envoyée par le formulaire de contact public : nom, e-mail, sujet, message, statut `NEW`/`PROCESSED`, empreinte de l'IP (`senderHash`) |

### Énumérations

- `Role` : `ADMIN`, `USER`, `COLLABORATOR`
- `AccountStatus` : `PENDING`, `APPROVED`, `REJECTED`
- `MessageKind` : `text`, `photo`, `poll`, `system`
- `PollType` : `ORDINARY`, `SESSION`
- `PollStatus` : `OPEN`, `CLOSED`, `CANCELLED`
- `AttendanceStatus` : `NON_VERIFIE`, `PRESENT`, `ABSENT`
- `GroupJoinStatus` : `PENDING`, `APPROVED`, `REJECTED`
- `SessionCalendarStatus` : `UPCOMING`, `COMPLETED`, `CANCELLED`
- `EstablishmentSuggestionStatus` : `PENDING`, `APPROVED`, `REJECTED`

## Contraintes et intégrité

- Clés primaires UUID (`@db.Uuid`) pour la plupart des tables ; clés composites pour les tables d'association.
- Suppressions en cascade pour les données liées à un groupe ou à un utilisateur (`GroupMember`, `Message`, `Poll`, `Notification`, `RefreshSession`, etc.).
- Suppressions restreintes (`onDelete: Restrict`) pour les références historiques importantes : auteur d'un message, organisateur d'un sondage, participants d'une séance, acteur d'une correction.
- Index composites pour les listes triées et paginées (par exemple `Message(groupId, createdAt, id)`, `Notification(userId, readAt, createdAt, id)`).
- Contraintes d'unicité métier : `RefreshSession` par utilisateur, `PollVote(pollId, userId)`, `PollGroup(pollId, groupId)`, `SessionCalendarEntry(userId, sessionId)`, `Notification(userId, sourceKey)`.
- Triggers et contraintes SQL complémentaires : migrations `202611030002_invariants`, `20261118100000_slot_validation`, et index de la migration `20261205030000_media_gallery_index`.

## Migrations

Les migrations sont dans `chtaw-team-backend/prisma/migrations/` et s'appliquent dans l'ordre chronologique. Le dépôt en contient 27 :

| Migration | Objet |
| --- | --- |
| `202611030001_init` | Schéma initial |
| `202611030002_invariants` | Contraintes d'intégrité |
| `202611030003_session_attendance` | Présences de séance |
| `202611030004_vote_user_index` | Index des votes par utilisateur |
| `202611040001_mandatory_attendance` | Présence obligatoire |
| `202611050001_admission_decisions` | Historique des admissions |
| `202611050002_notifications` | Notifications |
| `202611080001_durable_media` | Médias durables |
| `202611090001_firebase_auth` | Champs Firebase |
| `202611100001_collaborator_organizers` | Organisateurs (collaborateurs) |
| `202611110001_session_archives` | Archives de séances |
| `20261112150000_group_join_requests` | Demandes d'adhésion aux groupes |
| `20261116120000_session_capacity` | Capacité des créneaux |
| `20261116150000_establishments` | Établissements |
| `20261117100000_profile_photos_student_schools` | Photos de profil et écoles des membres |
| `20261117140000_shared_session_groups` | Séances partagées entre groupes |
| `20261118100000_slot_validation` | Validation des créneaux |
| `20261118120000_mentions_session_start` | Mentions et début de séance |
| `20261118160000_invited_administrators` | Administrateurs invités |
| `20261121180000_firebase_account_deletion` | Suppression différée des comptes Firebase |
| `20261126120000_public_contact` | Formulaire de contact public |
| `20261205030000_media_gallery_index` | Index de la galerie de médias |
| `20261205120000_personal_session_calendar` | Calendrier personnel des séances |
| `20261205233000_super_admin` | Rôle super administrateur (historique) |
| `20261206120000_super_audit_clear` | Nettoyage d'audit (historique) |
| `20261221160000_establishment_all_roles_detach` | Détachement des établissements pour tous les rôles |
| `20261222220000_remove_super_admin` | Suppression du rôle super administrateur |

Règles :

- En local : `npm run db:migrate` exécute `prisma migrate deploy` et applique les migrations en attente.
- En production : **sauvegarder la base avant toute migration**, vérifier l'état (`prisma migrate status`) puis n'exécuter `migrate deploy` que s'il reste des migrations en attente. `migrate deploy` n'efface jamais de données.
- Ne jamais exécuter `prisma migrate reset`, `prisma db push --force-reset` ou une suppression de volume sur une base réelle.
- Une migration déjà appliquée ne doit pas être modifiée : son nom et son contenu doivent correspondre à la ligne de `_prisma_migrations`. Pour un changement, créer une nouvelle migration.
- Créer une migration en local : modifier `prisma/schema.prisma`, puis `npx prisma migrate dev --name <nom_court>` dans `chtaw-team-backend/` (base de développement uniquement), et committer le dossier généré.

## Rôles PostgreSQL en production

L'exploitation sépare les privilèges :

- `chtaw_app` : rôle utilisé par l'API (connexion, lecture et écriture des données, aucun droit DDL) ;
- `chtaw_owner` : rôle propriétaire des tables, utilisé uniquement pour les migrations et les changements de schéma.

L'API ne doit jamais se connecter avec `chtaw_owner`. Les droits de `chtaw_app` sont accordés par les migrations et l'outillage d'exploitation (phase `roles`/`permissions`). En local, un seul rôle `chtaw` suffit.

## Seed (données initiales)

`npm run db:seed` exécute `chtaw-team-backend/prisma/seed.ts` :

- exige `DATABASE_URL`, `SEED_ADMIN_EMAIL` et `SEED_ADMIN_PASSWORD` (16 à 128 caractères) ;
- hache le mot de passe avec Argon2id ;
- crée le groupe général « Team Chtaw — Général » s'il n'existe pas ;
- crée l'administrateur s'il n'existe pas, ou vérifie un administrateur existant avec le même e-mail (refuse de promouvoir un compte non administrateur) ;
- ajoute l'administrateur à tous les groupes et les membres approuvés au groupe général ;
- n'affiche jamais les identifiants.

## Sauvegarde et restauration

### Sauvegarde

```bash
# En tant que postgres (ou un rôle de sauvegarde)
pg_dump -Fc -d chtaw -f /var/backups/chtaw-native/manuel/chtaw-avant.dump
sha256sum /var/backups/chtaw-native/manuel/chtaw-avant.dump > /var/backups/chtaw-native/manuel/chtaw-avant.dump.sha256
pg_restore --list /var/backups/chtaw-native/manuel/chtaw-avant.dump | grep -c "TABLE DATA"
```

Notes :

- `pg_dump -Fc` produit un format compressé personnalisé, restaurable avec `pg_restore`. Ce format n'inclut pas les rôles ; l'outil d'exploitation peut les recréer.
- Le dump inclut les médias stockés en base (`StoredMedia`) si `MEDIA_STORAGE` vaut `postgres` ou `dual`.
- Stocker les sauvegardes hors du dossier de l'application, avec des droits root uniquement (`chmod 600`).
- Vérifier la taille, la somme SHA-256 et le nombre de sections `TABLE DATA` après chaque dump.

### Comptage de contrôle

```sql
SELECT 'User='||count(*) FROM "User"
UNION ALL SELECT 'Message='||count(*) FROM "Message"
UNION ALL SELECT 'Poll='||count(*) FROM "Poll"
UNION ALL SELECT 'PollVote='||count(*) FROM "PollVote"
UNION ALL SELECT 'Group='||count(*) FROM "Group"
UNION ALL SELECT 'GroupMember='||count(*) FROM "GroupMember"
UNION ALL SELECT 'Notification='||count(*) FROM "Notification"
UNION ALL SELECT 'RefreshSession='||count(*) FROM "RefreshSession"
UNION ALL SELECT 'Establishment='||count(*) FROM "Establishment";
```

Comparer les compteurs avant et après un déploiement. Une nouvelle ligne `RefreshSession` peut apparaître si un membre se connecte pendant l'opération : c'est un fonctionnement normal.

### Restauration

Ne jamais restaurer directement par-dessus la base de production sans sauvegarde préalable.

1. Arrêter les services applicatifs (`chtaw-backend`, `chtaw-pwa`, `chtaw-showcase`).
2. Créer une base neuve (par exemple `chtaw_restore_<date>`) et y restaurer le dump : `pg_restore -d chtaw_restore_<date> --no-owner --role=chtaw_owner fichier.dump`.
3. Vérifier les compteurs et un contrôle applicatif (par exemple `SELECT 1`, quelques lignes).
4. Basculer la base applicative (renommage ou changement de `DATABASE_URL` dans la configuration d'exécution), redémarrer les services et vérifier.
5. Conserver l'ancienne base au moins jusqu'à validation complète.
