import { isPresenceCode, isScanOpen, nearestOpenSlot, presenceCode } from "../src/polls/presence.rules";

describe("QR de présence", () => {
  const start = new Date("2026-12-28T17:00:00Z");
  const slot = { startsAt: start, endsAt: new Date("2026-12-28T18:30:00Z") };
  const at = (time: string) => new Date(`2026-12-28T${time}:00Z`);

  it("n'accepte que le code signé par le serveur", () => {
    expect(isPresenceCode("secret", presenceCode("secret"))).toBe(true);
    expect(isPresenceCode("secret", presenceCode("autre"))).toBe(false);
    expect(isPresenceCode("secret", "faux")).toBe(false);
  });
  const open = (time: string) => isScanOpen(slot, new Date(time), "Africa/Tunis");
  it("reste ouvert toute la journée de la séance, à l'heure de Tunis", () => {
    expect(open("2026-12-27T22:59:00Z")).toBe(false);
    expect(open("2026-12-27T23:00:00Z")).toBe(true);
    expect(open("2026-12-28T22:59:00Z")).toBe(true);
    expect(open("2026-12-28T23:00:00Z")).toBe(false);
    expect(isScanOpen({ startsAt: null, endsAt: null }, at("17:00"), "Africa/Tunis")).toBe(false);
  });
  it("choisit la séance la plus proche quand il y en a deux", () => {
    const morning = { startsAt: at("08:00"), endsAt: at("09:00") };
    expect(nearestOpenSlot([morning, slot], at("08:30"), "Africa/Tunis")).toBe(morning);
    expect(nearestOpenSlot([morning, slot], at("15:00"), "Africa/Tunis")).toBe(slot);
  });
});
