import { createHmac, timingSafeEqual } from "node:crypto";

export type QrKind = "presence" | "payment";

// Chaque horaire a ses deux QR : stables, sans limite de temps, impossibles à deviner sans la clé du serveur.
const signature = (secret: string, kind: QrKind, optionId: string) =>
  createHmac("sha256", secret).update(`${kind}-qr:v2:${optionId}`).digest("base64url").slice(0, 32);
export function slotCode(secret: string, kind: QrKind, optionId: string) {
  return `${optionId}.${signature(secret, kind, optionId)}`;
}
// Rend l'horaire du code, ou null si le code est faux ou d'un autre type.
export function readSlotCode(secret: string, kind: QrKind, code: string) {
  const [optionId = "", given = "", ...rest] = code.split(".");
  const expected = Buffer.from(signature(secret, kind, optionId));
  const received = Buffer.from(given);
  if (rest.length || expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  return optionId;
}
