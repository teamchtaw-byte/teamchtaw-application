import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => vi.fn());
vi.mock("./api-client", () => ({ api: { request } }));
import { CODE_LENGTH, emailVerificationService } from "./email-verification.service";

describe("Vérification de l'e-mail par code", () => {
  beforeEach(() => request.mockReset());

  it("demande l'envoi du code sans corps de requête ni lien", async () => {
    request.mockResolvedValue({ sent: true, retryAfter: 60 });
    await expect(emailVerificationService.send()).resolves.toEqual({ sent: true, retryAfter: 60 });
    expect(request).toHaveBeenCalledWith("/auth/email-code/send", { method: "POST" });
  });

  it("transmet uniquement le code saisi pour la vérification", async () => {
    request.mockResolvedValue({ verified: true });
    await emailVerificationService.verify("123456");
    expect(request).toHaveBeenCalledWith("/auth/email-code/verify", { method: "POST", body: JSON.stringify({ code: "123456" }) });
    expect(CODE_LENGTH).toBe(6);
  });
});
