// Même règle que le store (stores/community.ts) : un compte non approuvé, ou dont l'e-mail Firebase n'est pas
// vérifié, n'a aucun groupe à suivre. Le serveur refuse d'ailleurs son socket ; ne pas le connecter évite
// une boucle de reconnexions (et de /auth/refresh) pendant que le nouvel élève attend de valider son e-mail.
export function canUseRealtime(
  user: { status?: string; emailVerified?: boolean } | undefined,
  firebase = process.env.NEXT_PUBLIC_AUTH_PROVIDER === "firebase",
) {
  if (!user || user.status !== "APPROVED") return false;
  return !(firebase && user.emailVerified === false);
}

// Après un refus du serveur sans « session:ready », on espace puis on abandonne les tentatives.
export const MAX_SERVER_REJECTIONS = 3;
export const serverRejectionDelay = (rejections: number) => 300 * 2 ** Math.max(0, rejections - 1);
