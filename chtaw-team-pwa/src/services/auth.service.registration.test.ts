import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(), signIn: vi.fn(), remove: vi.fn(), signOut: vi.fn(), register: vi.fn(), sendMail: vi.fn(),
  user: { getIdToken: vi.fn(async () => "token") },
}));
vi.mock("firebase/auth", () => ({
  createUserWithEmailAndPassword: mocks.create, signInWithEmailAndPassword: mocks.signIn,
  deleteUser: mocks.remove, signOut: mocks.signOut, sendEmailVerification: mocks.sendMail,
}));
vi.mock("./firebase", () => ({ firebaseEnabled: true, firebaseAuth: () => ({}), emailActionSettings: () => ({}) }));
vi.mock("./session-control", () => ({ isSignedOut: () => false }));
vi.mock("./api-client", async original => ({
  ...await original<typeof import("./api-client")>(),
  api: { firebaseRegisterWithPhoto: mocks.register },
}));
import { authService } from "./auth.service";
import { ApiError } from "./api-client";

const input = { firstName: "Nadia", lastName: "Test", email: "Nadia@Example.test", phone: "20123456", password: "un-mot-de-passe-long" };
const photo = new File(["x"], "p.jpg", { type: "image/jpeg" });
const account = { id: "u1" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({ user: mocks.user });
  mocks.signIn.mockResolvedValue({ user: mocks.user });
  mocks.remove.mockResolvedValue(undefined); mocks.signOut.mockResolvedValue(undefined);
  mocks.register.mockResolvedValue({ user: account }); mocks.sendMail.mockResolvedValue(undefined);
});

describe("Inscription Firebase : pas de compte orphelin", () => {
  it("retire le compte Firebase tout juste créé quand le serveur refuse (4xx)", async () => {
    mocks.register.mockRejectedValue(new ApiError(400, "La photo de profil est obligatoire."));
    await expect(authService.register(input as never, photo)).rejects.toMatchObject({ status: 400 });
    expect(mocks.remove).toHaveBeenCalledWith(mocks.user);
  });

  it("retire aussi le compte après une limite de tentatives (429)", async () => {
    mocks.register.mockRejectedValue(new ApiError(429, "Trop de tentatives."));
    await expect(authService.register(input as never, photo)).rejects.toMatchObject({ status: 429 });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });

  it("ne retire rien après une coupure réseau : l'inscription a pu aboutir côté serveur", async () => {
    mocks.register.mockRejectedValue(new ApiError(0, "Connexion au serveur impossible."));
    await expect(authService.register(input as never, photo)).rejects.toMatchObject({ status: 0 });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("ne retire rien après une erreur serveur 5xx", async () => {
    mocks.register.mockRejectedValue(new ApiError(503, "Indisponible."));
    await expect(authService.register(input as never, photo)).rejects.toMatchObject({ status: 503 });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("ne retire jamais un compte repris (adresse déjà connue de Firebase)", async () => {
    mocks.create.mockRejectedValue({ code: "auth/email-already-in-use" });
    mocks.register.mockRejectedValue(new ApiError(409, "Compte déjà inscrit."));
    await expect(authService.register(input as never, photo)).rejects.toMatchObject({ status: 409 });
    expect(mocks.signIn).toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("n'efface pas un compte créé si seul l'envoi du lien échoue", async () => {
    mocks.sendMail.mockRejectedValue(new Error("mail"));
    await expect(authService.register(input as never, photo)).rejects.toMatchObject({ status: 503 });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("ne retire rien quand l'inscription réussit", async () => {
    await expect(authService.register(input as never, photo)).resolves.toBe(account);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
