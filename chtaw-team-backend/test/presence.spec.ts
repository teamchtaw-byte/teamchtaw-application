import { readSlotCode, slotCode } from "../src/polls/presence.rules";

describe("QR d'une séance", () => {
  const code = slotCode("secret", "presence", "seance-1");

  it("désigne sa séance et reste le même", () => {
    expect(readSlotCode("secret", "presence", code)).toBe("seance-1");
    expect(slotCode("secret", "presence", "seance-1")).toBe(code);
    expect(slotCode("secret", "presence", "seance-2")).not.toBe(code);
  });
  it("refuse un code faux, d'un autre type ou modifié vers une autre séance", () => {
    expect(readSlotCode("autre", "presence", code)).toBeNull();
    expect(readSlotCode("secret", "payment", code)).toBeNull();
    expect(readSlotCode("secret", "presence", code.replace("seance-1", "seance-2"))).toBeNull();
    expect(readSlotCode("secret", "presence", `${code}.x`)).toBeNull();
    expect(readSlotCode("secret", "presence", "faux")).toBeNull();
  });
});
