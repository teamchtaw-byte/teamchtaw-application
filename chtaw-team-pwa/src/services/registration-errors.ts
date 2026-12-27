// Messages d'inscription selon le code d'erreur Firebase Auth (jamais le texte brut de Firebase).
export const REGISTRATION_ERRORS = {
  taken: "Cette adresse e-mail est déjà utilisée. Connectez-vous, ou utilisez « Mot de passe oublié » si vous n’avez plus votre mot de passe.",
  weakPassword: "Mot de passe refusé. Choisissez-en un plus long et plus varié.",
  invalidEmail: "Adresse e-mail invalide. Vérifiez-la et réessayez.",
  network: "Connexion impossible. Vérifiez votre réseau et réessayez.",
  tooMany: "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
  generic: "Inscription impossible pour le moment. Réessayez dans un instant ou contactez l’administrateur.",
} as const;

export function firebaseErrorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

export function registrationError(code: string): { status: number; message: string } {
  switch (code) {
    case "auth/email-already-in-use":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return { status: 409, message: REGISTRATION_ERRORS.taken };
    case "auth/weak-password":
      return { status: 400, message: REGISTRATION_ERRORS.weakPassword };
    case "auth/invalid-email":
      return { status: 400, message: REGISTRATION_ERRORS.invalidEmail };
    case "auth/network-request-failed":
      return { status: 0, message: REGISTRATION_ERRORS.network };
    case "auth/too-many-requests":
      return { status: 429, message: REGISTRATION_ERRORS.tooMany };
    default:
      return { status: 503, message: REGISTRATION_ERRORS.generic };
  }
}
