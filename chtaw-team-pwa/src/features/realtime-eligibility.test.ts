import { describe, expect, it } from "vitest";
import { canUseRealtime, MAX_SERVER_REJECTIONS, serverRejectionDelay } from "./realtime-eligibility";

describe("Éligibilité au temps réel", () => {
  it("refuse sans utilisateur et pour un compte non approuvé", () => {
    expect(canUseRealtime(undefined, true)).toBe(false);
    expect(canUseRealtime({ status: "PENDING", emailVerified: true }, true)).toBe(false);
    expect(canUseRealtime({ status: "REJECTED" }, false)).toBe(false);
  });
  it("refuse un nouvel élève Firebase dont l'e-mail n'est pas vérifié", () => {
    expect(canUseRealtime({ status: "APPROVED", emailVerified: false }, true)).toBe(false);
  });
  it("accepte un compte approuvé et vérifié, et ignore emailVerified hors Firebase", () => {
    expect(canUseRealtime({ status: "APPROVED", emailVerified: true }, true)).toBe(true);
    expect(canUseRealtime({ status: "APPROVED" }, true)).toBe(true);
    expect(canUseRealtime({ status: "APPROVED", emailVerified: false }, false)).toBe(true);
  });
  it("espace les nouvelles tentatives puis s'arrête", () => {
    expect([1, 2, 3].map(serverRejectionDelay)).toEqual([300, 600, 1200]);
    expect(MAX_SERVER_REJECTIONS).toBe(3);
  });
});
