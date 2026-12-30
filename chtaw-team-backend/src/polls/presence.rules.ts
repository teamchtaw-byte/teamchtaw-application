import { createHmac, timingSafeEqual } from "node:crypto";

// Durée utilisée quand un horaire n'a pas d'heure de fin.
export const DEFAULT_SESSION_MS = 2 * 60 * 60 * 1000;

// Code du QR affiché à l'entrée : stable (il est imprimé) et impossible à deviner sans la clé du serveur.
export function presenceCode(secret: string) {
  return createHmac("sha256", secret).update("presence-qr:v1").digest("base64url").slice(0, 32);
}
export function isPresenceCode(secret: string, code: string) {
  const expected = Buffer.from(presenceCode(secret));
  const given = Buffer.from(code);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
type Slot = { startsAt: Date | null; endsAt: Date | null };
const day = (date: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" }).format(date);
const end = (slot: Slot) => slot.endsAt?.getTime() ?? slot.startsAt!.getTime() + DEFAULT_SESSION_MS;
// Ouvert toute la journée de la séance ; une séance qui passe minuit reste ouverte jusqu'à sa fin.
export function isScanOpen(slot: Slot, now: Date, timeZone: string) {
  if (!slot.startsAt) return false;
  return day(slot.startsAt, timeZone) === day(now, timeZone) || (now >= slot.startsAt && now.getTime() <= end(slot));
}
// Plusieurs séances le même jour : on pointe la plus proche de l'heure du scan.
export function nearestOpenSlot<T extends Slot>(slots: T[], now: Date, timeZone: string) {
  const distance = (slot: T) => Math.max(slot.startsAt!.getTime() - now.getTime(), now.getTime() - end(slot), 0);
  return slots.filter((slot) => isScanOpen(slot, now, timeZone)).sort((a, b) => distance(a) - distance(b))[0];
}
