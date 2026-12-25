# Fonctionnalités et rôles

Cette page décrit ce que l'application permet de faire, selon le rôle du compte.

## Comptes et rôles

### Rôles

| Rôle | Espace | Accès principal |
| --- | --- | --- |
| `USER` | `/app` | Groupes, messages, sondages, séances, calendrier, présences, notifications, profil |
| `COLLABORATOR` | `/collaborator` (+ `/app`) | Organisateur : création de séances, feuilles de présence, rapports, alertes d'absence |
| `ADMIN` | `/admin` (+ `/collaborator`, `/app`) | Administration complète de la plateforme |

### Statuts de compte

| Statut | Signification |
| --- | --- |
| `PENDING` | Compte créé, en attente de validation par un administrateur |
| `APPROVED` | Compte accepté : accès aux espaces internes (si l'e-mail est vérifié) |
| `REJECTED` | Compte refusé : page `/account-rejected` |

Un compte `PENDING` peut seulement consulter son état, compléter son profil et gérer sa photo (`@AllowUnapproved()`). Un compte dont l'e-mail n'est pas vérifié est aussi bloqué avant l'accès complet.

### Cycle de vie d'un compte

1. Inscription sur `/register` : prénom, nom, e-mail, mot de passe, téléphone, établissement (choisi dans la liste ou proposé), photo de profil obligatoire.
2. Vérification de l'adresse e-mail (`/verify-email`), gérée par Firebase Authentication en mode `firebase` ou par les liens de compte du backend (`AccountLink`) en mode `legacy`.
3. Validation par un administrateur (`/admin/users`, statut « en attente ») : approbation ou refus, avec historique (`AdmissionDecision`).
4. Accès à l'espace membre. L'administrateur peut ensuite désactiver, bannir temporairement (`suspendedUntil`) ou supprimer un compte.

### Administrateurs et organisateurs

- Un `ADMIN` peut créer d'autres administrateurs (`/admin/administrators`) et des collaborateurs (`/admin/collaborators`).
- Un collaborateur (`COLLABORATOR`) est un organisateur : il crée et gère ses séances et pointe les présences. Ses droits peuvent être limités à certains groupes (`GroupMember` + `PUT /admin/collaborators/:id/groups/:groupId`).
- Les invitations et réinitialisations de mot de passe passent par des liens de compte à durée limitée ; aucun mot de passe n'est envoyé en clair.

## Site vitrine public (`teamchtaw.com`)

- Présentation de l'application (carrousel, guide d'utilisation, FAQ, section de téléchargement).
- Formulaire de contact (`POST /api/v1/contact`) : nom, e-mail, sujet (inscription, approbation, connexion, séances, autre), message. Protection anti-spam : champ piège `website` (doit rester vide), 3 demandes maximum par adresse IP toutes les 15 minutes.
- Liens vers l'installation de la PWA (`VITE_PWA_URL`).
- Deux langues : français et anglais (`?lang=fr` ou `?lang=en`).
- `robots.txt` et `sitemap.xml` générés par le site.

## Application membre (PWA)

### Pages publiques

| Page | Rôle |
| --- | --- |
| `/login` | Connexion (e-mail + mot de passe, ou Firebase si activé) |
| `/register` | Création de compte avec photo de profil |
| `/forgot-password` | Demande de réinitialisation du mot de passe |
| `/verify-email` | Vérification de l'adresse e-mail |
| `/pending-approval` | Écran d'attente pour un compte `PENDING` |
| `/account-rejected` | Message pour un compte refusé |
| `/account-action` et `/auth/action` | Ouverture des liens d'action reçus par e-mail (invitation, réinitialisation) |
| `/install` | Guide d'installation de la PWA (Android, iOS, ordinateur) |
| `/privacy` | Page de confidentialité |
| `/` | Écran de bienvenue (présentation, accès à la connexion et à l'inscription) |

### Espace membre (`/app`)

| Page | Rôle |
| --- | --- |
| `/app` | Accueil : raccourcis, activité récente, prochaines séances |
| `/app/groups` | Liste des groupes, annuaire, demande d'adhésion à un groupe |
| `/app/groups/[groupId]` | Conversation du groupe : messages texte, photos, sondages, séances et signalements |
| `/app/sessions/[sessionId]` | Détail d'une séance : créneaux, capacité, inscription, présence |
| `/app/calendar` | Calendrier personnel des séances (passées et à venir) |
| `/app/attendance` | Mes présences et mon historique |
| `/app/notifications` | Liste des notifications, lecture, réglages de notification |
| `/app/profile` | Profil, photo, établissement, téléphone, bio |
| `/app/settings` | Préférences (langue, thème, notifications, installation PWA, déconnexion) |

Fonctionnalités clés côté membre :

- **Groupes** : un groupe « général » contient tous les membres approuvés. Les autres groupes sont créés par les administrateurs. Un membre peut demander à rejoindre un groupe visible dans l'annuaire ; un administrateur accepte ou refuse la demande (`GroupJoinRequest`). Les administrateurs ajoutent, retirent ou déplacent des membres.
- **Messages** : texte jusqu'à 4 000 caractères, photos, sondages et séances partagés sous forme de cartes. Mentions d'utilisateurs (`@`), suppression selon les permissions (auteur ou administrateur), signalement pour modération (`ModerationReport`).
- **Sondages ordinaires** : question, description, options, choix unique ou multiple, date de fin facultative. Un vote par utilisateur (`PollVote`), remplaçable tant que le sondage est ouvert.
- **Séances (sondages de type `SESSION`)** : créneaux date/heure avec capacité facultative, publication dans un ou plusieurs groupes (`PollGroup`), participants figés à la publication (`SessionParticipant`), votes/inscriptions par créneau, liste d'attente selon la capacité, calendrier personnel (`SessionCalendarEntry`), rappels avant les créneaux confirmés, présences (`NON_VERIFIE`, `PRESENT`, `ABSENT`) avec historique des corrections (`SessionAttendanceEdit`), gestion des absences et alertes d'absence.
- **Notifications** : générées pour les nouveaux messages, sondages, séances et rappels ; préférences par catégorie (général, messages, sondages, rappels de séance) ; Web Push si la configuration VAPID est présente ; ouverture directe de l'élément concerné (`GET /notifications/:id/target`, `POST /notifications/:id/open`).
- **Photos** : photo de profil, photos dans les conversations, galerie par groupe (`/media`).
- **PWA** : manifeste, service worker avec page hors ligne, installation sur l'écran d'accueil, interface en français et en anglais, thème clair, sombre ou système.

## Espace organisateur (`/collaborator`)

Réservé aux rôles `COLLABORATOR` et `ADMIN` (`@Organizer()` dans l'API).

| Page | Rôle |
| --- | --- |
| `/collaborator` | Accueil organisateur |
| `/collaborator/polls` | Sondages et séances que l'organisateur crée ou gère |
| `/collaborator/attendance` | Liste des séances à pointer |
| `/collaborator/attendance/[sessionId]` | Feuille de présence d'une séance : présents, absents, non vérifiés, justification d'absence, corrections |
| `/collaborator/reports` | Rapports et alertes d'absence des participants |

Fonctionnalités clés :

- Créer des séances et des sondages dans les groupes autorisés (`POST /groups/:groupId/polls`).
- Partager une même séance dans plusieurs groupes.
- Modifier une séance (description, créneaux, capacité, statut), valider ou supprimer un créneau.
- Inscrire ou retirer un participant, confirmer une absence, enregistrer la feuille de présence.
- Consulter l'historique de présence d'un membre, les alertes d'absence et les rapports.
- Exporter les données de présence.

## Espace administrateur (`/admin`)

Réservé au rôle `ADMIN` (`@Admin()`).

| Page | Rôle |
| --- | --- |
| `/admin` | Tableau de bord : statistiques et raccourcis |
| `/admin/users` | Utilisateurs, filtres, approbations (`/admin/approvals` redirige vers `/admin/users?status=PENDING`), désactivation, suppression, export |
| `/admin/administrators` | Comptes administrateurs : création, invitation, réinitialisation |
| `/admin/collaborators` | Collaborateurs (organisateurs) : création, invitation, réinitialisation, droits par groupe, désactivation |
| `/admin/collaborator-reports` | Rapports des collaborateurs |
| `/admin/groups` et `/admin/groups/[groupId]` | Groupes : création, modification, suppression, membres, demandes d'adhésion |
| `/admin/polls` | Tous les sondages et séances |
| `/admin/calendar` | Calendrier global des séances |
| `/admin/attendance` et `/admin/attendance/[sessionId]` | Vue d'ensemble des présences et détail par séance |
| `/admin/establishments` | Établissements (écoles) et suggestions proposées par les membres |
| `/admin/contact` | Demandes reçues par le formulaire de contact (traitées / nouvelles) |

Autres fonctions d'administration côté API :

- `GET /admin/stats` : compteurs globaux.
- `GET /admin/students/export` : export Excel (`.xlsx`, via `exceljs`) des étudiants.
- Désactivation/bannissement d'un membre, suppression de compte avec suppression différée de l'identité Firebase (`FirebaseAccountDeletion`).
- Gestion des établissements : création, renommage, suppression contrôlée (un établissement utilisé par des membres ne peut pas être supprimé), révision des suggestions.
- Demandes de contact : marquer comme traitée, supprimer.

## Limites et règles importantes

- **Approbation obligatoire** : aucun accès aux groupes, messages ou sondages sans statut `APPROVED` et e-mail vérifié.
- **Accès aux groupes** : toutes les lectures et écritures de messages, sondages et médias d'un groupe vérifient l'appartenance au groupe (et le rôle pour les actions d'administration).
- **Confidentialité des sondages** : les résultats et les détails des votes sont filtrés selon l'audience de l'utilisateur ; un membre ne voit pas les votes des autres quand le sondage est confidentiel.
- **Séances** : la liste des participants est gelée à la publication ; les changements ultérieurs sont explicites et tracés (`SessionAttendanceEdit`, `AttendanceEdit`).
- **Suppression** : un groupe général ne peut pas être supprimé ; un compte supprimé ne peut pas être recréé avec la même identité Firebase (`FirebaseAccountDeletion.completedAt`).
