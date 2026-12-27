export function normalizeTunisianPhone(value: unknown) {
  if (typeof value !== "string") return value;
  const phone = value.replace(/[\s()\-]/g, "");
  if (/^\d{8}$/.test(phone)) return `+216${phone}`;
  if (/^00216\d{8}$/.test(phone)) return `+${phone.slice(2)}`;
  // Indicatif saisi sans « + » : 216 suivi de 8 chiffres (11 chiffres au total, donc sans ambiguïté).
  if (/^216\d{8}$/.test(phone)) return `+${phone}`;
  return phone;
}
