import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { LocalMediaStorage, DualMediaStorage } from "../src/uploads/storage.module";
describe("Reversible private storage preparation", () => {
  it("publishes private files atomically and removes paired derivatives on the existing deletion path", async () => {
    const directory = await mkdtemp(join(tmpdir(), "chtaw-private-files-"));
    const storage = new LocalMediaStorage(new ConfigService({ UPLOAD_DIR: directory }));
    const key = randomUUID() + ".webp", derivative = key.replace(".webp", ".thumb.webp");
    await storage.put(key, Buffer.from("original")); await storage.put(derivative, Buffer.from("thumb"));
    await expect(storage.put(key, Buffer.from("overwrite"))).rejects.toThrow();
    expect(await readFile(join(directory, key), "utf8")).toBe("original");
    await storage.remove(key); await expect(storage.open(derivative)).rejects.toThrow();
  });
  it("keeps dual writes rollback-compatible and falls back only for missing local files", async () => {
    const local = { open: jest.fn().mockRejectedValue(Object.assign(Error("missing"), { code: "ENOENT" })), put: jest.fn(), remove: jest.fn() };
    const postgres = { open: jest.fn().mockResolvedValue("stream"), put: jest.fn(), remove: jest.fn() };
    const storage = new DualMediaStorage(local, postgres);
    await expect(storage.open("key")).resolves.toBe("stream");
    await storage.put("key", Buffer.from("bytes")); expect(postgres.put).toHaveBeenCalled(); expect(local.put).toHaveBeenCalled();
    local.open.mockRejectedValue(Object.assign(Error("denied"), { code: "EACCES" }));
    await expect(storage.open("key")).rejects.toThrow("denied");
    local.put.mockRejectedValue(Error("disk full"));
    await expect(storage.put("new", Buffer.from("bytes"))).rejects.toThrow("disk full"); expect(postgres.remove).toHaveBeenCalledWith("new");
  });
});
