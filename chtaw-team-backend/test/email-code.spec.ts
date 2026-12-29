import "reflect-metadata";
import { ConfigService } from "@nestjs/config";
import { BadRequestException, ConflictException, HttpException, ServiceUnavailableException } from "@nestjs/common";
import { CODE_TTL_MS, EmailCodeService, MAX_ATTEMPTS, MAX_SENDS_PER_HOUR, RESEND_COOLDOWN_MS } from "../src/auth/email-code.service";
import { AccountMailer } from "../src/auth/account-links.service";
import type { Actor } from "../src/common/access";

type Row = { codeHash: string; expiresAt: Date; attempts: number; sentAt: Date; windowStart: Date; sentInWindow: number };

function setup(options: { firebase?: boolean; verified?: boolean; status?: string } = {}) {
  const rows = new Map<string, Row>();
  const userUpdate = jest.fn();
  const tx = {
    $queryRaw: jest.fn(),
    emailVerificationCode: {
      findUnique: async ({ where }: { where: { userId: string } }) => rows.get(where.userId) ?? null,
      upsert: async ({ where, create, update }: { where: { userId: string }; create: Partial<Row>; update: Partial<Row> }) => {
        const current = rows.get(where.userId);
        const now = new Date();
        rows.set(where.userId, current ? { ...current, ...update } : { attempts: 0, sentAt: now, windowStart: now, sentInWindow: 1, ...create } as Row);
      },
      update: async ({ where, data }: { where: { userId: string }; data: { attempts: { increment: number } } }) => {
        const current = rows.get(where.userId)!;
        rows.set(where.userId, { ...current, attempts: current.attempts + data.attempts.increment });
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => { rows.delete(where.userId); },
    },
    user: { update: userUpdate, findUnique: async () => ({ firebaseUid: "firebase-uid", firstName: "Élève", lastName: "Test", email: "eleve@example.invalid", phone: "+21620123456", role: "USER", status: options.status ?? "PENDING" }) },
  };
  const db = { ...tx, $transaction: async (work: unknown) => Array.isArray(work) ? Promise.all(work) : (work as (t: typeof tx) => unknown)(tx) };
  const firebase = { enabled: options.firebase ?? true, markEmailVerified: jest.fn().mockResolvedValue(undefined) };
  const mailer = { sendVerificationCode: jest.fn().mockResolvedValue(undefined), sendRegistrationNotice: jest.fn().mockResolvedValue(undefined) };
  const config = new ConfigService({ JWT_ACCESS_SECRET: "a".repeat(64) });
  const service = new EmailCodeService(db as never, config, firebase as never, mailer as never);
  const actor = { id: "11111111-1111-4111-8111-111111111111", email: "eleve@example.invalid", emailVerified: options.verified ?? false } as unknown as Actor;
  const lastCode = () => mailer.sendVerificationCode.mock.calls.at(-1)![1] as string;
  return { service, rows, firebase, mailer, actor, userUpdate, lastCode };
}
const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

describe("Avis d'inscription à l'équipe", () => {
  it("contient le nom, l'e-mail et le téléphone de l'élève, sans lien", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    const mailer = new AccountMailer(new ConfigService({ RESEND_API_KEY: "re_test", ACCOUNT_EMAIL_FROM: "test@example.invalid", ACCOUNT_ACTION_ORIGIN: "https://app.example.invalid" }));
    await mailer.sendRegistrationNotice({ firstName: "Élève", lastName: "Test", email: "eleve@example.invalid", phone: "+21620123456" });
    const body = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string) as { text: string };
    expect(body.text).toBe("Élève Test attend l’approbation de son compte Chtaw Team.\nE-mail : eleve@example.invalid\nTéléphone : +21620123456");
    fetchMock.mockRestore();
  });
});

describe("Vérification de l'e-mail par code à 6 chiffres", () => {
  beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date("2026-12-28T10:00:00Z")); });
  afterEach(() => jest.useRealTimers());

  it("envoie un code à 6 chiffres sans jamais le stocker en clair", async () => {
    const { service, mailer, rows, actor, lastCode } = setup();
    await expect(service.send(actor)).resolves.toEqual({ sent: true, retryAfter: 60 });
    expect(mailer.sendVerificationCode).toHaveBeenCalledWith("eleve@example.invalid", expect.stringMatching(/^\d{6}$/));
    const stored = rows.get(actor.id)!;
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(lastCode());
  });

  it("n'envoie qu'un seul e-mail pendant le délai d'attente (double appel, double clic)", async () => {
    const { service, mailer, actor } = setup();
    await service.send(actor);
    await expect(service.send(actor)).resolves.toEqual({ sent: false, retryAfter: 60 });
    jest.setSystemTime(Date.now() + 20_000);
    await expect(service.send(actor)).resolves.toEqual({ sent: false, retryAfter: 40 });
    expect(mailer.sendVerificationCode).toHaveBeenCalledTimes(1);
    jest.setSystemTime(Date.now() + RESEND_COOLDOWN_MS);
    await expect(service.send(actor)).resolves.toMatchObject({ sent: true });
    expect(mailer.sendVerificationCode).toHaveBeenCalledTimes(2);
  });

  it("limite le nombre d'envois par heure", async () => {
    const { service, actor } = setup();
    for (let i = 0; i < MAX_SENDS_PER_HOUR; i++) {
      await service.send(actor);
      jest.setSystemTime(Date.now() + RESEND_COOLDOWN_MS + 1000);
    }
    await expect(service.send(actor)).rejects.toMatchObject({ status: 429 });
  });

  it("accepte le bon code, marque Firebase et ne le laisse servir qu'une fois", async () => {
    const { service, firebase, userUpdate, rows, actor, lastCode } = setup();
    await service.send(actor);
    await expect(service.verify(actor, lastCode())).resolves.toEqual({ verified: true });
    expect(firebase.markEmailVerified).toHaveBeenCalledWith("firebase-uid");
    expect(userUpdate).toHaveBeenCalledWith({ where: { id: actor.id }, data: { emailVerified: true } });
    expect(rows.has(actor.id)).toBe(false);
    await expect(service.verify(actor, lastCode())).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuse un mauvais code, compte les essais puis verrouille même le bon code", async () => {
    const { service, firebase, actor, lastCode } = setup();
    await service.send(actor);
    const good = lastCode();
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++)
      await expect(service.verify(actor, wrongCode(good))).rejects.toMatchObject({ status: 400 });
    await expect(service.verify(actor, wrongCode(good))).rejects.toMatchObject({ status: 429 });
    await expect(service.verify(actor, good)).rejects.toMatchObject({ status: 429 });
    expect(firebase.markEmailVerified).not.toHaveBeenCalled();
  });

  it("un nouveau code remet les essais à zéro et annule l'ancien", async () => {
    const { service, actor, lastCode } = setup();
    await service.send(actor);
    const first = lastCode();
    await expect(service.verify(actor, wrongCode(first))).rejects.toBeInstanceOf(BadRequestException);
    jest.setSystemTime(Date.now() + RESEND_COOLDOWN_MS + 1000);
    await service.send(actor);
    const second = lastCode();
    if (second !== first) await expect(service.verify(actor, first)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.verify(actor, second)).resolves.toEqual({ verified: true });
  });

  it("refuse un code expiré après 10 minutes", async () => {
    const { service, firebase, actor, lastCode } = setup();
    await service.send(actor);
    jest.setSystemTime(Date.now() + CODE_TTL_MS + 1000);
    await expect(service.verify(actor, lastCode())).rejects.toThrow("expiré");
    expect(firebase.markEmailVerified).not.toHaveBeenCalled();
  });

  it("n'accepte pas le code d'un autre compte", async () => {
    const a = setup(), b = setup();
    await a.service.send(a.actor);
    await b.service.send(b.actor);
    const other = { ...b.actor, id: "22222222-2222-4222-8222-222222222222" } as Actor;
    b.rows.set(other.id, { ...b.rows.get(b.actor.id)! });
    await expect(b.service.verify(other, b.lastCode())).rejects.toBeInstanceOf(BadRequestException);
  });

  it("si l'e-mail ne part pas, le renvoi reste possible tout de suite", async () => {
    const { service, mailer, rows, actor } = setup();
    mailer.sendVerificationCode.mockRejectedValueOnce(new ServiceUnavailableException("down"));
    await expect(service.send(actor)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(rows.has(actor.id)).toBe(false);
    await expect(service.send(actor)).resolves.toMatchObject({ sent: true });
  });

  it("ne s'applique ni hors Firebase ni à une adresse déjà vérifiée", async () => {
    const legacy = setup({ firebase: false });
    await expect(legacy.service.send(legacy.actor)).rejects.toBeInstanceOf(BadRequestException);
    const done = setup({ verified: true });
    await expect(done.service.send(done.actor)).rejects.toBeInstanceOf(ConflictException);
    await expect(done.service.verify(done.actor, "123456")).rejects.toBeInstanceOf(HttpException);
  });

  it("prévient l'équipe une seule fois, après le bon code, pour un compte à approuver", async () => {
    const { service, mailer, actor, lastCode } = setup();
    await service.send(actor);
    await expect(service.verify(actor, wrongCode(lastCode()))).rejects.toBeInstanceOf(BadRequestException);
    expect(mailer.sendRegistrationNotice).not.toHaveBeenCalled();
    await service.verify(actor, lastCode());
    expect(mailer.sendRegistrationNotice).toHaveBeenCalledTimes(1);
    expect(mailer.sendRegistrationNotice).toHaveBeenCalledWith(expect.objectContaining({ email: "eleve@example.invalid", phone: "+21620123456" }));
  });

  it("ne prévient pas pour un compte déjà approuvé, et un avis en échec ne bloque pas l'élève", async () => {
    const approved = setup({ status: "APPROVED" });
    await approved.service.send(approved.actor);
    await approved.service.verify(approved.actor, approved.lastCode());
    expect(approved.mailer.sendRegistrationNotice).not.toHaveBeenCalled();
    const failing = setup();
    failing.mailer.sendRegistrationNotice.mockRejectedValueOnce(new ServiceUnavailableException("down"));
    await failing.service.send(failing.actor);
    await expect(failing.service.verify(failing.actor, failing.lastCode())).resolves.toEqual({ verified: true });
  });
});
