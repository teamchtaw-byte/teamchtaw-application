import "reflect-metadata";
import "dotenv/config";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { randomUUID } from "node:crypto";
import * as argon2 from "argon2";
import { PrismaService } from "../src/prisma/prisma.module";
import { configureApp } from "../src/bootstrap";

describe("QR propres à chaque séance", () => {
  let app: INestApplication;
  let db: PrismaService;
  let admin: string, voter: string, walkIn: string;
  let voterId: string, walkInId: string, groupId: string;
  const password = "Session-Qr-Test-2026!";
  const api = () => request(app.getHttpServer());
  const auth = (token = admin) => ({ Authorization: `Bearer ${token}` });
  let days = 0;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || process.env.ISOLATED_TEST_DATABASE !== new URL(url).pathname.slice(1))
      throw Error("A newly created isolated test database is required.");
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
    const { AppModule } = await import("../src/app.module");
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(module.createNestApplication({ bodyParser: false, logger: false }));
    await app.init();
    db = app.get(PrismaService);
    const suffix = randomUUID();
    const hash = await argon2.hash(password);
    const make = async (name: string, role: "ADMIN" | "USER") => {
      const user = await db.user.create({
        data: { email: `${name}-${suffix}@qr.invalid`, passwordHash: hash, firstName: name, lastName: "Test", role, status: "APPROVED" },
      });
      const token = (await api().post("/api/v1/auth/login").send({ email: user.email, password }).expect(200)).body.accessToken as string;
      return { id: user.id, token };
    };
    const a = await make("admin", "ADMIN"), v = await make("voter", "USER"), w = await make("walkin", "USER");
    admin = a.token; voter = v.token; walkIn = w.token; voterId = v.id; walkInId = w.id;
    groupId = (await api().post("/api/v1/groups").set(auth()).send({ name: `QR ${suffix}` }).expect(201)).body.id;
    // L'élève sans vote n'est même pas membre du groupe.
    await db.groupMember.create({ data: { groupId, userId: voterId } });
    await api().put("/api/v1/admin/session-price").set(auth()).send({ amount: 10000 }).expect(200);
  });
  afterAll(async () => { await app?.close(); });

  async function create(mandatoryAttendance: boolean) {
    const start = Date.now() + ++days * 86400000;
    const poll = (await api().post(`/api/v1/groups/${groupId}/polls`).set(auth()).send({
      type: "SESSION", mandatoryAttendance, question: `Séance ${randomUUID()}`, singleChoice: true, capacities: [1], status: "OPEN",
      options: ["17h"], startsAt: [new Date(start).toISOString()], slotEndsAt: [new Date(start + 3600000).toISOString()],
    }).expect(201)).body;
    const optionId = poll.options[0].id as string;
    await api().post(`/api/v1/polls/${poll.id}/votes`).set(auth(voter)).send({ optionIds: [optionId] }).expect(201);
    const detail = (await api().get(`/api/v1/admin/sessions/${optionId}`).set(auth()).expect(200)).body;
    return { pollId: poll.id as string, optionId, codes: detail.codes as { presence: string; payment: string } };
  }
  const detail = async (optionId: string) => (await api().get(`/api/v1/admin/sessions/${optionId}`).set(auth()).expect(200)).body;
  const row = async (optionId: string, userId: string) => (await detail(optionId)).students.find((s: { userId: string }) => s.userId === userId);

  for (const mandatory of [false, true]) {
    describe(mandatory ? "séance obligatoire" : "séance libre", () => {
      it("accepte un élève sans vote, avant la séance, même complète", async () => {
        const session = await create(mandatory);
        await api().post("/api/v1/presence/scan").set(auth(walkIn)).send({ code: session.codes.presence }).expect(201);
        const waiting = await row(session.optionId, walkInId);
        expect(waiting).toMatchObject({ voted: false, attendance: "NON_VERIFIE" });
        await api().post(`/api/v1/admin/presence/${waiting.scanId}`).set(auth()).send({ status: "APPROVED" }).expect(201);
        expect(await row(session.optionId, walkInId)).toMatchObject({ voted: false, attendance: "PRESENT", payment: "UNPAID", scanId: null });
        expect((await detail(session.optionId))).toMatchObject({ voted: 1, present: 1 });
      });

      it("le QR de paiement pointe la présence et règle cette séance", async () => {
        const session = await create(mandatory);
        const scanned = (await api().post("/api/v1/payments/scan").set(auth(voter)).send({ code: session.codes.payment }).expect(201)).body;
        expect(scanned.presence).not.toBeNull();
        expect(scanned.session).toMatchObject({ optionId: session.optionId, due: 10000, paid: false, pending: 0 });
        await api().post("/api/v1/payments").set(auth(voter)).send({ code: session.codes.payment, kind: "SESSION", amount: 10000 }).expect(201);
        const waiting = await row(session.optionId, voterId);
        await api().post(`/api/v1/admin/payments/${waiting.pending.id}`).set(auth()).send({ status: "APPROVED" }).expect(201);
        expect(await row(session.optionId, voterId)).toMatchObject({ voted: true, attendance: "PRESENT", payment: "PAID", received: 10000, pending: null });
      });
    });
  }

  it("accepte le QR après la séance et refuse un code d'un autre type ou d'une séance annulée", async () => {
    const session = await create(false);
    await db.pollOption.update({ where: { id: session.optionId }, data: { startsAt: new Date(Date.now() - 30 * 86400000), endsAt: new Date(Date.now() - 30 * 86400000 + 3600000) } });
    await api().post("/api/v1/presence/scan").set(auth(voter)).send({ code: session.codes.presence }).expect(201);
    await api().post("/api/v1/presence/scan").set(auth(voter)).send({ code: session.codes.payment }).expect(400);
    await db.poll.update({ where: { id: session.pollId }, data: { status: "CANCELLED" } });
    await api().post("/api/v1/presence/scan").set(auth(voter)).send({ code: session.codes.presence }).expect(404);
    expect((await detail(session.optionId)).codes).toBeNull();
  });

  it("laisse l'admin seul confirmer l'abonnement de 5 DT", async () => {
    const url = `/api/v1/admin/members/${walkInId}/access`;
    await api().post(url).set(auth(walkIn)).expect(403);
    await api().post(url).set(auth()).expect(201);
    expect((await api().get(`/api/v1/admin/members/${walkInId}`).set(auth()).expect(200)).body.access).toEqual({ fee: 5000, paid: true });
    expect((await api().get("/api/v1/payments/me").set(auth(walkIn)).expect(200)).body.access.paid).toBe(true);
    await api().post(url).set(auth()).expect(409);
  });

  it("liste les séances du jour et l'historique, réservés à l'admin", async () => {
    const session = await create(false);
    await db.pollOption.update({ where: { id: session.optionId }, data: { startsAt: new Date() } });
    const today = (await api().get("/api/v1/admin/sessions/today").set(auth()).expect(200)).body.items;
    expect(today.map((item: { optionId: string }) => item.optionId)).toContain(session.optionId);
    const history = (await api().get("/api/v1/admin/sessions?limit=2").set(auth()).expect(200)).body;
    expect(history.items).toHaveLength(2);
    expect(history.nextCursor).toBeTruthy();
    await api().get("/api/v1/admin/sessions").set(auth(voter)).expect(403);
    // Filtre par date : la journée de Tunis, de minuit à minuit.
    await db.pollOption.update({ where: { id: session.optionId }, data: { startsAt: new Date("2030-03-09T23:30:00Z"), endsAt: new Date("2030-03-10T00:30:00Z") } });
    const on = async (date: string) => (await api().get(`/api/v1/admin/sessions?date=${date}`).set(auth()).expect(200)).body.items.map((item: { optionId: string }) => item.optionId);
    expect(await on("2030-03-10")).toEqual([session.optionId]);
    expect(await on("2030-03-09")).toEqual([]);
    await api().get("/api/v1/admin/sessions?date=hier").set(auth()).expect(400);
  });
});
