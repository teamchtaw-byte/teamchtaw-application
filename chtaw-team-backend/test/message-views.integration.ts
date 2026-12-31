import "reflect-metadata";
import "dotenv/config";
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { randomUUID } from "node:crypto";
import * as argon2 from "argon2";
import { PrismaService } from "../src/prisma/prisma.module";
import { configureApp } from "../src/bootstrap";

describe("Vues des messages", () => {
  let app: INestApplication;
  let db: PrismaService;
  let admin: { id: string; token: string }, reader: { id: string; token: string }, other: { id: string; token: string }, outsider: { id: string; token: string };
  let groupId: string;
  const password = "Message-Views-Test-2026!";
  const api = () => request(app.getHttpServer());
  const auth = (user: { token: string }) => ({ Authorization: `Bearer ${user.token}` });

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
      const user = await db.user.create({ data: { email: `${name}-${suffix}@views.invalid`, passwordHash: hash, firstName: name, lastName: "Test", role, status: "APPROVED" } });
      const token = (await api().post("/api/v1/auth/login").send({ email: user.email, password }).expect(200)).body.accessToken as string;
      return { id: user.id, token };
    };
    admin = await make("admin", "ADMIN");
    reader = await make("reader", "USER");
    other = await make("other", "USER");
    outsider = await make("outsider", "USER");
    groupId = (await api().post("/api/v1/groups").set(auth(admin)).send({ name: `Vues ${suffix}` }).expect(201)).body.id;
    await db.groupMember.createMany({ data: [reader, other].map((user) => ({ groupId, userId: user.id })) });
  });
  afterAll(async () => { await app?.close(); });

  const send = async (text: string) => (await api().post(`/api/v1/groups/${groupId}/messages`).set(auth(admin)).send({ text }).expect(201)).body.id as string;
  const views = async (id: string) => {
    const body = (await api().get(`/api/v1/groups/${groupId}/messages/${id}/views`).set(auth(admin)).expect(200)).body;
    return { seen: body.seen.map((m: { id: string }) => m.id), notSeen: body.notSeen.map((m: { id: string }) => m.id) };
  };

  it("montre à l'admin qui a vu chaque message", async () => {
    const first = await send("premier");
    expect(await views(first)).toEqual({ seen: [], notSeen: [other.id, reader.id] });
    await api().post(`/api/v1/groups/${groupId}/messages/seen`).set(auth(reader)).expect(201);
    expect(await views(first)).toEqual({ seen: [reader.id], notSeen: [other.id] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await send("second");
    expect((await views(second)).seen).toEqual([]);
  });
  it("refuse la liste aux élèves et l'accès au groupe aux non-membres", async () => {
    const id = await send("privé");
    await api().get(`/api/v1/groups/${groupId}/messages/${id}/views`).set(auth(reader)).expect(403);
    await api().post(`/api/v1/groups/${groupId}/messages/seen`).set(auth(outsider)).expect((response) => {
      if (response.status < 400) throw Error("Un non-membre ne doit pas être enregistré.");
    });
    expect(await db.groupView.count({ where: { userId: outsider.id } })).toBe(0);
  });
});
