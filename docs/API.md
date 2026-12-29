# API REST et temps réel

L'API est fournie par `chtaw-team-backend/`. Toutes les routes HTTP sont sous le préfixe `/api/v1`. La documentation interactive Swagger est disponible sur `/docs` quand `SWAGGER_ENABLED=true` (développement uniquement par défaut).

## Conventions

- **Format** : JSON (`Content-Type: application/json`), sauf envoi de photos (`multipart/form-data`).
- **Authentification** : en-tête `Authorization: Bearer <accessToken>` pour toutes les routes sauf celles marquées `Public`.
- **Session navigateur** : `POST /auth/login`, `/auth/firebase`, `/auth/refresh` et `/auth/logout-browser` lisent le cookie de rafraîchissement quand la requête porte l'en-tête `X-Session-Transport: cookie` (valeur utilisée par la PWA). Sans cet en-tête, le jeton de rafraîchissement est passé dans le corps JSON.
- **Rôles** : `ADMIN`, `COLLABORATOR`, `USER`. Sauf mention contraire, une route exige un compte `APPROVED` avec e-mail vérifié.
- **Pagination** : les listes paginées renvoient `{ "items": [...], "nextCursor": "uuid | null" }`. Le curseur se transmet par `?cursor=<uuid>`.
- **Santé** : `GET /api/v1/health` → `200 {"status":"ok"}` (public, vérifie la base).

### Format d'erreur

```json
{
  "statusCode": 401,
  "message": { "message": "Email ou mot de passe Firebase incorrect.", "error": "Unauthorized", "statusCode": 401 },
  "requestId": "74c17ba4-bcdf-4d21-a55e-b5b0939a0874",
  "timestamp": "2026-12-25T21:55:21.736Z"
}
```

Codes usuels : `400` validation, `401` non authentifié, `403` compte non approuvé ou rôle insuffisant, `404` introuvable, `409` conflit, `429` trop de requêtes.

### Limites de débit (par défaut)

| Route | Limite |
| --- | --- |
| Global HTTP | 120 requêtes / minute |
| `POST /auth/register`, `/auth/login`, `/auth/firebase` | 5 / minute |
| `POST /auth/refresh` | 10 / minute |
| `POST /contact` | 3 / 15 minutes par IP |
| `POST /users/me/photo` | 10 / minute |
| Socket.IO | 60 paquets / minute par socket |

## Authentification

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | Public | Inscription `multipart/form-data` : `email`, `password`, `firstName`, `lastName`, `phone`, `establishmentId` ou `proposedEstablishmentName`, `file` (photo obligatoire, 5 Mo max) |
| POST | `/auth/login` | Public | Connexion `{ email, password }` (mode `legacy`) |
| POST | `/auth/firebase` | Public | Connexion ou inscription via Firebase `{ idToken, firstName?, lastName?, phone?, establishmentId?, proposedEstablishmentName? }` (multipart si `file` est joint) |
| POST | `/auth/refresh` | Public (cookie ou corps) | Renouvelle le jeton d'accès et fait tourner le jeton de rafraîchissement |
| POST | `/auth/email-code/send` | Authentifié, non approuvé accepté | Envoie un code à 6 chiffres à l'adresse du compte (valable 10 min). Réponse `{ sent, retryAfter }` ; `sent: false` si un code vient déjà de partir (délai de 60 s). 5 envois par heure au maximum ; `409` si l'adresse est déjà vérifiée |
| POST | `/auth/email-code/verify` | Authentifié, non approuvé accepté | Corps `{ code }` (6 chiffres). Marque l'adresse vérifiée (`{ verified: true }`). `400` code incorrect ou expiré, `429` après 5 essais (demander un nouveau code) |
| POST | `/auth/logout-browser` | Public (cookie) | Révoque la session du navigateur et efface le cookie (`204`) |
| POST | `/auth/logout` | Authentifié, non approuvé accepté | Révoque la session courante (`204`) |
| GET | `/auth/me` | Authentifié, non approuvé accepté | Profil de l'utilisateur courant (sans `sessionId`) |
| POST | `/auth/account-links/forgot` | Public | Demande un lien de réinitialisation ou d'invitation |
| POST | `/auth/account-links/redeem` | Public | Utilise un lien `{ token, password }` |
| POST | `/auth/account-links/activate-firebase` | Public | Active un compte invité avec un jeton Firebase |

Réponse de connexion (`/auth/login`, `/auth/firebase`, `/auth/refresh`) :

```json
{ "accessToken": "…", "expiresIn": 900, "userId": "uuid", "sessionId": "uuid", "user": { "…": "…" } }
```

En mode navigateur (`X-Session-Transport: cookie`), le champ `refreshToken` n'est pas renvoyé : il est placé dans un cookie `HttpOnly`.

## Utilisateurs et profils

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/users/me` | Non approuvé accepté | Profil complet |
| PATCH | `/users/me` | Non approuvé accepté | Modifier prénom, nom, téléphone, bio, établissement |
| POST | `/users/me/photo` | Non approuvé accepté | Téléverser la photo de profil (`multipart`, champ `file`) |
| DELETE | `/users/me/photo` | Non approuvé accepté | Supprimer la photo de profil |
| GET | `/profile-photos/:userId/:photoId` | Authentifié | Lire une photo de profil (privé, `no-store`) |
| GET | `/users` | Admin | Lister les utilisateurs (filtres, pagination) |
| GET | `/users/members` | Admin | Lister les membres (filtres, pagination) |
| DELETE | `/users/:id` | Admin | Supprimer un compte (`204`) |
| PATCH | `/admin/students/:id/disabled` | Admin | Désactiver / réactiver un étudiant |
| GET | `/admin/students/export` | Admin | Export Excel des étudiants |
| GET | `/admin/stats` | Admin | Statistiques globales |

## Approbations

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/approvals` | Admin | Comptes en attente |
| GET | `/approvals/:userId/history` | Admin | Historique des décisions pour un compte |
| PATCH | `/approvals/:userId` | Admin | Approuver ou refuser un compte |

## Administrateurs et collaborateurs

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET / POST | `/admin/administrators` | Admin | Lister / créer un administrateur |
| POST | `/admin/administrators/:id/invitation` | Admin | Renvoyer une invitation |
| POST | `/admin/administrators/:id/reset-password` | Admin | Envoyer un lien de réinitialisation |
| GET / POST | `/admin/collaborators` | Admin | Lister / créer un collaborateur |
| PATCH | `/admin/collaborators/:id/disabled` | Admin | Désactiver / réactiver |
| POST | `/admin/collaborators/:id/invitation` | Admin | Renvoyer une invitation |
| POST | `/admin/collaborators/:id/reset-password` | Admin | Envoyer un lien de réinitialisation |
| PUT | `/admin/collaborators/:id/groups/:groupId` | Admin | Autoriser ou retirer l'accès à un groupe |
| GET | `/organizer/participants` | Organisateur | Participants des groupes de l'organisateur |

## Groupes et adhésions

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/groups` | Membre approuvé | Groupes de l'utilisateur |
| GET | `/groups/directory` | Membre approuvé | Annuaire des groupes |
| GET | `/groups/directory/:id/image/:imageId` | Membre approuvé | Image de groupe dans l'annuaire |
| GET | `/groups/:id` | Membre du groupe | Détail d'un groupe |
| POST | `/groups/:id/join-requests` | Membre approuvé | Demander à rejoindre un groupe |
| GET | `/groups/join-requests` | Admin | Demandes d'adhésion en attente |
| PATCH | `/groups/join-requests/:id` | Admin | Accepter ou refuser une demande |
| POST | `/groups` | Admin | Créer un groupe |
| PATCH | `/groups/:id` | Admin | Modifier un groupe |
| DELETE | `/groups/:id` | Admin | Supprimer un groupe (`204`, impossible pour le groupe général) |
| PUT | `/groups/:id/members/:userId` | Admin | Ajouter un membre |
| DELETE | `/groups/:id/members/:userId` | Admin | Retirer un membre |
| POST | `/groups/members/:userId/move` | Admin | Déplacer un membre d'un groupe à un autre |

## Messages

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/groups/:groupId/messages` | Membre du groupe | Historique (pagination par curseur) |
| POST | `/groups/:groupId/messages` | Membre du groupe | Envoyer un message `{ text }` |
| DELETE | `/groups/:groupId/messages/:id` | Auteur ou admin | Supprimer un message |
| POST | `/groups/:groupId/messages/:id/report` | Membre du groupe | Signaler un message |

L'envoi en temps réel utilise l'événement Socket.IO `message:send` (même service, mêmes contrôles).

## Médias et téléversements

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| POST | `/groups/:groupId/photos` | Membre du groupe | Envoyer une photo (JPEG/PNG/WebP/GIF, 5 Mo par défaut) |
| GET | `/uploads/:id` | Membre du groupe | Lire l'image convertie en WebP |
| GET | `/uploads/:id/thumbnail` | Membre du groupe | Vignette |
| GET | `/groups/:groupId/media` | Membre du groupe | Galerie paginée du groupe |
| GET | `/groups/:groupId/media/summary` | Membre du groupe | Compteurs de la galerie |

## Sondages et séances

### Sondages

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/polls` | Membre approuvé | Sondages visibles (pagination) |
| GET | `/polls/:id` | Membre approuvé | Détail d'un sondage |
| POST | `/groups/:groupId/polls` | Organisateur | Créer un sondage (`ORDINARY`) ou une séance (`SESSION`) |
| POST | `/polls/:id/votes` | Membre approuvé | Voter |
| PUT | `/polls/:id/votes` | Membre approuvé | Remplacer son vote |
| GET | `/polls/:id/results` | Membre approuvé | Résultats (filtrés selon l'audience) |
| PATCH | `/polls/:id` | Organisateur | Modifier une séance / un sondage |
| DELETE | `/polls/:id` | Organisateur | Supprimer (`204`) |
| POST | `/polls/:id/groups` | Organisateur | Partager la séance dans d'autres groupes |

### Créneaux, participants et présences

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| POST | `/polls/:id/options/:optionId/validate` | Organisateur | Valider un créneau |
| DELETE | `/polls/:id/options/:optionId` | Organisateur | Supprimer un créneau |
| GET | `/polls/:id/attendance` | Organisateur | Feuille de présence |
| PUT | `/polls/:id/attendance` | Organisateur | Enregistrer la feuille de présence |
| PUT | `/polls/:id/attendance/participants/:userId` | Organisateur | Inscrire ou retirer un participant |
| PUT | `/polls/:id/attendance/absence/:userId` | Organisateur | Confirmer une absence |
| GET | `/users/:id/attendance` | Organisateur | Historique de présence d'un membre |
| GET | `/attendance/me` | Membre approuvé | Mes présences |
| GET | `/attendance/me/history` | Membre approuvé | Mon historique (privé, `no-store`) |
| GET | `/admin/attendance` | Organisateur | Vue d'ensemble des présences |
| GET | `/admin/attendance/sessions` | Organisateur | Séances à pointer |
| GET | `/admin/attendance/reports` | Organisateur | Rapports de présence |
| GET | `/admin/absence-alerts` | Organisateur | Alertes d'absence |
| PATCH | `/admin/absence-alerts/:id/read` | Organisateur | Marquer une alerte comme lue |
| GET | `/organizer/absence-alerts/:id` | Organisateur | Détail d'une alerte |
| PUT | `/organizer/absence-alerts/:id/confirm` | Organisateur | Confirmer le traitement d'une alerte |
| GET | `/calendar/me` | Membre approuvé | Calendrier personnel des séances |

## Notifications

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/notifications` | Membre approuvé | Liste des notifications (pagination) |
| PATCH | `/notifications/read-all` | Membre approuvé | Tout marquer comme lu |
| PATCH | `/notifications/:id/read` | Membre approuvé | Marquer comme lue |
| GET | `/notifications/:id/target` | Membre approuvé | Élément cible (groupe, message, séance) |
| POST | `/notifications/:id/open` | Membre approuvé | Enregistrer l'ouverture |
| DELETE | `/notifications/:id` | Membre approuvé | Supprimer une notification |
| GET | `/notifications/preferences` | Membre approuvé | Préférences de notification |
| PATCH | `/notifications/preferences` | Membre approuvé | Modifier les préférences (général, messages, sondages, rappels) |
| GET | `/notifications/push-config` | Membre approuvé | Clé publique VAPID et état Push |
| GET | `/notifications/subscriptions` | Membre approuvé | Abonnements Push de l'utilisateur |
| POST | `/notifications/subscriptions` | Membre approuvé | Enregistrer un abonnement Push |
| DELETE | `/notifications/subscriptions/:id` | Membre approuvé | Supprimer un abonnement (`204`) |

## Établissements

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/establishments` | Public | Liste des établissements |
| GET / POST | `/admin/establishments` | Admin | Lister / créer |
| GET / PATCH / DELETE | `/admin/establishments/:id` | Admin | Détail / modifier / supprimer (corps `{ replacementId? }` si des membres y sont rattachés) |
| GET | `/admin/establishment-suggestions` | Admin | Suggestions proposées par les membres |
| PATCH | `/admin/establishment-suggestions/:id` | Admin | Approuver ou refuser une suggestion |
| PATCH | `/admin/students/:id/establishment` | Admin | Assigner un établissement à un membre |

## Contact

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| POST | `/contact` | Public | Envoyer une demande `{ name, email, subject, message, website }` ; `subject` ∈ `registration`, `approval`, `login`, `sessions`, `other` ; `website` doit être vide |
| GET | `/admin/contact-requests` | Admin | Lister les demandes (pagination) |
| GET | `/admin/contact-requests/:id` | Admin | Détail |
| PATCH | `/admin/contact-requests/:id` | Admin | Passer à `NEW` ou `PROCESSED` |
| DELETE | `/admin/contact-requests/:id` | Admin | Supprimer |

## Analytique

| Méthode | Route | Accès | Description |
| --- | --- | --- | --- |
| GET | `/admin/analytics` | Admin | Résumé sur une période (`query` : période) |
| GET | `/admin/analytics/sessions` | Admin | Statistiques des séances |
| GET | `/admin/analytics/alerts` | Admin | Alertes |

## Temps réel Socket.IO

- **URL** : l'origine du backend (`NEXT_PUBLIC_SOCKET_URL`), espace de noms `/community`.
- **Authentification** : `io(url + "/community", { auth: { token: accessToken } })`. Un jeton invalide ou expiré, ou un e-mail non vérifié, entraîne la déconnexion immédiate.
- **Événement de bienvenue** : `session:ready` `{ userId, status }`.

### Messages du client vers le serveur

| Événement | Charge utile | Réponse |
| --- | --- | --- |
| `group:join` | `{ groupId }` | `{ ok: true, groupId }` ou `{ ok: false, error }` |
| `group:leave` | `{ groupId }` | `{ ok: true }` |
| `message:send` | `{ groupId, text }` | `{ ok: true, message }` ou `{ ok: false, error }` |

### Événements du serveur vers le client

`message:created`, `message:deleted`, `poll:created`, `poll:updated`, `poll:deleted`, `group:updated`, `group:removed`, `group:member-added`, `group:member-removed`, `user:reviewed`, `user:deleted`, `session:revoked`, `notification:changed`.

Les événements de groupe ne sont envoyés qu'aux sockets qui ont rejoint le salon du groupe et qui ont encore accès au groupe. Les charges utiles des sondages sont filtrées selon l'audience.

## Exemples

```bash
# Santé
curl https://api.teamchtaw.com/api/v1/health

# Connexion (mode legacy) et récupération du jeton d'accès
curl -X POST https://api.teamchtaw.com/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -H "Origin: https://app.teamchtaw.com" \
  -d '{"email":"utilisateur@exemple.tn","password":"motdepasse123"}'

# Requête authentifiée
curl https://api.teamchtaw.com/api/v1/users/me \
  -H "Authorization: Bearer <accessToken>"

# Déconnexion de la session navigateur (cookie)
curl -X POST https://app.teamchtaw.com/api/v1/auth/logout-browser \
  -H "Content-Type: application/json" \
  -H "X-Session-Transport: cookie" \
  -H "Origin: https://app.teamchtaw.com" \
  -b cookies.txt -c cookies.txt -d '{}'
```

En production derrière Caddy, `https://app.teamchtaw.com/api/v1/*` est transmis à l'API : les deux origines (`https://api.teamchtaw.com` et `https://app.teamchtaw.com`) doivent figurer dans `CORS_ORIGINS`.
