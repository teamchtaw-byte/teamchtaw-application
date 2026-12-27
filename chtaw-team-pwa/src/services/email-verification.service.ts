import { api } from "./api-client";

// Vérification de l'adresse e-mail par un code à 6 chiffres (aucun lien). Le serveur envoie et contrôle le code.
export const CODE_LENGTH = 6;
export const emailVerificationService = {
  // Idempotent côté serveur pendant le délai d'attente : `sent: false` signifie « un code vient déjà de partir ».
  send: () => api.request<{ sent: boolean; retryAfter: number }>("/auth/email-code/send", { method: "POST" }),
  verify: (code: string) =>
    api.request<{ verified: true }>("/auth/email-code/verify", { method: "POST", body: JSON.stringify({ code }) }),
};
