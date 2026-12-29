import "reflect-metadata";
import "dotenv/config";
import { INestApplication, UnauthorizedException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { randomUUID } from "node:crypto";
import request from "supertest";
import sharp from "sharp";
import { PrismaService } from "../src/prisma/prisma.module";
import { FirebaseIdentity } from "../src/auth/firebase.service";
import { AccountMailer } from "../src/auth/account-links.service";
import { configureApp } from "../src/bootstrap";
import { MEDIA_STORAGE, PostgresMediaStorage } from "../src/uploads/storage.module";

// Vérification de l'adresse e-mail par code à 6 chiffres, de bout en bout : HTTP réel + PostgreSQL jetable.
describe("Vérification de l'e-mail par code (isolated PostgreSQL)", () => {
  let app: INestApplication, db: PrismaService, photo: Buffer;
  const uid = randomUUID();
  const email = `code-${uid}@integration.test`;
  const idToken = "test-token-" + "c".repeat(110);
  const authTime = Math.floor(Date.now() / 1000);
  const state = { verified: false };
  const sent: Array<{ to: string; code: string }> = [];
  const markEmailVerified = jest.fn(async () => { state.verified = true; });
  const notices = jest.fn(async (_student: { firstName: string; lastName: string }) => {});
  let accessToken: string, userId: string;
  const api = () => request(app.getHttpServer());
  const headers = () => ({ Authorization: `Bearer ${accessToken}` });
  const lastCode = () => sent.at(-1)!.code;
  const wrong = () => (lastCode() === "000000" ? "111111" : "000000");

  beforeAll(async () => {
    photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#bbccdd" } }).png().toBuffer();
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !/^\/chtaw_test_[a-f0-9]{12}$/.test(new URL(url).pathname) || process.env.ISOLATED_TEST_DATABASE !== new URL(url).pathname.slice(1)) throw Error("Fresh isolated test database required.");
    process.env.DATABASE_URL = url;
    const { AppModule } = await import("../src/app.module");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FirebaseIdentity).useValue({
        enabled: true,
        verify: async (raw: string) => { if (raw !== idToken) throw new UnauthorizedException(); return { uid, email, auth_time: authTime }; },
        session: async (boundUid: string, time: number) => {
          if (boundUid !== uid || time !== authTime) throw new UnauthorizedException();
          return { email, emailVerified: state.verified };
        },
        markEmailVerified,
      })
      .overrideProvider(AccountMailer).useValue({ sendVerificationCode: async (to: string, code: string) => { sent.push({ to, code }); }, sendRegistrationNotice: notices })
      .overrideProvider(MEDIA_STORAGE).useFactory({ factory: (prisma: PrismaService) => new PostgresMediaStorage(prisma), inject: [PrismaService] })
      .compile();
    app = configureApp(module.createNestApplication({ bodyParser: false, logger: false }));
    await app.listen(0, "127.0.0.1"); db = app.get(PrismaService);
    if (!await db.group.findFirst({ where: { isGeneral: true } })) await db.group.create({ data: { name: "Isolated test general group", isGeneral: true } });
    const result = await api().post("/api/v1/auth/firebase").field("idToken", idToken).field("firstName", "Code").field("lastName", "Test")
      .field("proposedEstablishmentName", "Code school").field("phone", "+21620123456").attach("file", photo, "registration.png").expect(200);
    accessToken = result.body.accessToken; userId = result.body.user.id;
    expect(result.body.user.emailVerified).toBe(false);
  });
  afterAll(async () => { await app?.close(); });

  it("exige une session", async () => {
    await api().post("/api/v1/auth/email-code/send").expect(401);
    await api().post("/api/v1/auth/email-code/verify").send({ code: "123456" }).expect(401);
  });

  it("envoie un code à 6 chiffres à l'adresse du compte, une seule fois pendant le délai d'attente", async () => {
    const first = await api().post("/api/v1/auth/email-code/send").set(headers()).expect(200);
    expect(first.body).toEqual({ sent: true, retryAfter: 60 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: email, code: expect.stringMatching(/^\d{6}$/) });
    const second = await api().post("/api/v1/auth/email-code/send").set(headers()).expect(200);
    expect(second.body).toMatchObject({ sent: false });
    expect(sent).toHaveLength(1);
    const stored = await db.emailVerificationCode.findUniqueOrThrow({ where: { userId } });
    expect(stored.codeHash).not.toContain(lastCode());
  });

  it("refuse un format invalide et un mauvais code, sans vérifier le compte", async () => {
    await api().post("/api/v1/auth/email-code/verify").set(headers()).send({ code: "12ab56" }).expect(400);
    await api().post("/api/v1/auth/email-code/verify").set(headers()).send({ code: "12345" }).expect(400);
    await api().post("/api/v1/auth/email-code/verify").set(headers()).send({ code: wrong() }).expect(400);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).emailVerified).toBe(false);
    expect(markEmailVerified).not.toHaveBeenCalled();
    await api().get("/api/v1/groups").set(headers()).expect(403);
  });

  it("vérifie l'adresse avec le bon code, marque Firebase et ouvre la suite du parcours", async () => {
    await api().post("/api/v1/auth/email-code/verify").set(headers()).send({ code: lastCode() }).expect(200).expect({ verified: true });
    expect(markEmailVerified).toHaveBeenCalledTimes(1);
    expect(notices).toHaveBeenCalledTimes(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).emailVerified).toBe(true);
    expect(await db.emailVerificationCode.count({ where: { userId } })).toBe(0);
    const me = await api().get("/api/v1/auth/me").set(headers()).expect(200);
    expect(me.body).toMatchObject({ emailVerified: true, status: "PENDING" });
  });

  it("n'accepte plus ni envoi ni vérification une fois l'adresse vérifiée", async () => {
    await api().post("/api/v1/auth/email-code/send").set(headers()).expect(409);
    await api().post("/api/v1/auth/email-code/verify").set(headers()).send({ code: "123456" }).expect(409);
  });
});
