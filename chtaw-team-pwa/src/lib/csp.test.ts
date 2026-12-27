import { describe, expect, it } from "vitest";

async function policy() {
  // next.config.ts lit ces variables au chargement : des URL factices valides suffisent.
  process.env.NEXT_PUBLIC_API_URL = "https://api.example.invalid/api/v1";
  process.env.NEXT_PUBLIC_SOCKET_URL = "https://api.example.invalid";
  const { default: config } = await import("../../next.config");
  const rules = await config.headers!();
  const header = rules[0]!.headers.find((item) => item.key === "Content-Security-Policy");
  return Object.fromEntries(
    header!.value.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name, sources];
    }),
  ) as Record<string, string[]>;
}

describe("Content-Security-Policy", () => {
  it("autorise les sons locaux (data:, blob:) sans ouvrir de source externe", async () => {
    const csp = await policy();
    expect(csp["media-src"]).toEqual(expect.arrayContaining(["'self'", "data:", "blob:"]));
    expect(csp["media-src"]!.some((source) => /^https?:/.test(source))).toBe(false);
  });

  it("garde les protections essentielles", async () => {
    const csp = await policy();
    expect(csp["object-src"]).toEqual(["'none'"]);
    expect(csp["frame-ancestors"]).toEqual(["'none'"]);
    expect(csp["default-src"]).toEqual(["'self'"]);
  });
});
