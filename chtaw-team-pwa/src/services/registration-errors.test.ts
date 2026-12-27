import { describe, expect, it } from "vitest";
import { firebaseErrorCode, registrationError, REGISTRATION_ERRORS } from "./registration-errors";

describe("Erreurs d'inscription Firebase", () => {
  it.each([
    ["auth/email-already-in-use", REGISTRATION_ERRORS.taken],
    ["auth/invalid-credential", REGISTRATION_ERRORS.taken],
    ["auth/wrong-password", REGISTRATION_ERRORS.taken],
    ["auth/weak-password", REGISTRATION_ERRORS.weakPassword],
    ["auth/invalid-email", REGISTRATION_ERRORS.invalidEmail],
    ["auth/network-request-failed", REGISTRATION_ERRORS.network],
    ["auth/too-many-requests", REGISTRATION_ERRORS.tooMany],
    ["auth/quelque-chose-d-inconnu", REGISTRATION_ERRORS.generic],
    ["", REGISTRATION_ERRORS.generic],
  ])("%s → message précis", (code, message) => {
    expect(registrationError(code).message).toBe(message);
  });

  it("distingue une panne réseau (0) d'une limite de débit (429)", () => {
    expect(registrationError("auth/network-request-failed").status).toBe(0);
    expect(registrationError("auth/too-many-requests").status).toBe(429);
  });

  it("lit le code sans exposer le texte brut de Firebase", () => {
    expect(firebaseErrorCode({ code: "auth/weak-password", message: "Firebase: Password should be..." })).toBe("auth/weak-password");
    expect(firebaseErrorCode(new Error("boom"))).toBe("");
    expect(firebaseErrorCode(null)).toBe("");
    for (const value of Object.values(REGISTRATION_ERRORS)) expect(value).not.toMatch(/Firebase/i);
  });
});
