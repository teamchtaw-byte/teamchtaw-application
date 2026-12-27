import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (...args: unknown[]) => void;
const fake = vi.hoisted(() => {
  const listeners = new Map<string, Listener>();
  const socket = {
    connected: false,
    active: false,
    on: (event: string, listener: Listener) => { listeners.set(event, listener); return socket; },
    connect: vi.fn(),
    disconnect: vi.fn(),
    removeAllListeners: vi.fn(),
    io: {},
  };
  return { listeners, socket, refresh: vi.fn() };
});

vi.mock("socket.io-client", () => ({ io: () => fake.socket }));
vi.mock("./api-client", () => ({
  api: { accessToken: async () => "token", onToken: () => () => undefined, refresh: fake.refresh },
}));
vi.mock("./media.service", () => ({ mediaChanges: { emit: vi.fn() } }));

import { RealtimeService } from "./realtime.service";

const handlers = {
  message: vi.fn(), poll: vi.fn(), group: vi.fn(), removed: vi.fn(), membership: vi.fn(),
  reviewed: vi.fn(), reconnected: async () => undefined, status: vi.fn(),
};

describe("Reconnexion du temps réel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fake.listeners.clear();
    fake.socket.connect.mockClear();
    fake.refresh.mockReset().mockResolvedValue({});
  });
  afterEach(() => vi.useRealTimers());

  it("cesse de reconnecter un serveur qui refuse le socket en boucle (e-mail non vérifié)", async () => {
    const service = new RealtimeService(handlers, "https://api.example.invalid");
    service.start();
    expect(fake.socket.connect).toHaveBeenCalledTimes(1);
    for (let attempt = 0; attempt < 8; attempt++) {
      fake.listeners.get("disconnect")!("io server disconnect");
      await vi.advanceTimersByTimeAsync(5000);
    }
    // 1 connexion initiale + 3 tentatives au plus, et autant de /auth/refresh : pas de boucle infinie.
    expect(fake.socket.connect).toHaveBeenCalledTimes(4);
    expect(fake.refresh).toHaveBeenCalledTimes(3);
    service.stop();
  });

  it("repart de zéro dès que le serveur accepte la session", async () => {
    const service = new RealtimeService(handlers, "https://api.example.invalid");
    service.start();
    for (let attempt = 0; attempt < 2; attempt++) {
      fake.listeners.get("disconnect")!("io server disconnect");
      await vi.advanceTimersByTimeAsync(5000);
    }
    fake.listeners.get("session:ready")!();
    await vi.advanceTimersByTimeAsync(10);
    fake.refresh.mockClear();
    fake.listeners.get("disconnect")!("io server disconnect");
    await vi.advanceTimersByTimeAsync(5000);
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    service.stop();
  });
});
