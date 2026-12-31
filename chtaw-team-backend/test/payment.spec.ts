import { priceAt, allocate, summarizeSessions } from "../src/polls/payment.rules";

describe("paiement des séances", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, n));
  const prices = [{ amount: 10000, validFrom: day(10) }, { amount: 12000, validFrom: day(20) }];

  it("garde l'ancien prix pour les séances passées", () => {
    expect(priceAt(prices, day(1))).toBe(10000);
    expect(priceAt(prices, day(19))).toBe(10000);
    expect(priceAt(prices, day(21))).toBe(12000);
    expect(priceAt([], day(1))).toBeNull();
  });
  it("règle les plus anciennes d'abord et compte le reste dû", () => {
    expect(summarizeSessions([day(21), day(11), day(12)], prices, 15000)).toEqual({ paid: 1, unpaid: 2, due: 17000 });
    expect(summarizeSessions([day(11)], prices, 10000)).toEqual({ paid: 1, unpaid: 0, due: 0 });
  });
  it("sans prix fixé, les séances restent non payées sans montant", () => {
    expect(summarizeSessions([day(11)], [], 5000)).toEqual({ paid: 0, unpaid: 1, due: 0 });
  });
});

describe("paiement fixé par l'admin", () => {
  const prices = [{ amount: 10000, validFrom: new Date("2026-01-01") }];
  const day = (n: number) => new Date(`2026-12-${n}T17:00:00Z`);
  it("prime sur les sommes versées, qui passent à la séance suivante", () => {
    const result = allocate([{ date: day(10), settled: false }, { date: day(11) }, { date: day(12), settled: true }], prices, 10000);
    expect(result.items.map((item) => item.paid)).toEqual([false, true, true]);
    expect(result).toMatchObject({ paid: 2, unpaid: 1, due: 10000 });
  });
});

it("compte le montant saisi par l'admin et le reste dû", () => {
  const prices = [{ amount: 10_000, validFrom: new Date("2026-01-01") }];
  const result = allocate([
    { date: new Date("2026-02-01"), settled: false, amount: 4_000 },
    { date: new Date("2026-02-02"), settled: true, amount: 12_000 },
    { date: new Date("2026-02-03") },
  ], prices, 13_000);
  expect(result.items.map((item) => item.received)).toEqual([4_000, 12_000, 10_000]);
  expect(result).toMatchObject({ paid: 2, unpaid: 1, due: 6_000, received: 26_000, credit: 3_000 });
});

it("laisse un versement postérieur régler une séance marquée non payée", () => {
  const prices = [{ amount: 10_000, validFrom: new Date("2026-01-01") }];
  const sessions = [{ date: new Date("2026-02-01"), settled: false, decidedAt: new Date("2026-02-05") }];
  expect(allocate(sessions, prices, [{ amount: 10_000, at: new Date("2026-02-03") }])).toMatchObject({ paid: 0, due: 10_000, credit: 10_000 });
  expect(allocate(sessions, prices, [{ amount: 10_000, at: new Date("2026-02-06") }])).toMatchObject({ paid: 1, due: 0, credit: 0 });
});

it("règle d'abord la séance dont le QR a été scanné, le surplus va aux plus anciennes", () => {
  const prices = [{ amount: 10_000, validFrom: new Date("2026-01-01") }];
  const sessions = [{ optionId: "a", date: new Date("2026-02-01") }, { optionId: "b", date: new Date("2026-02-02") }];
  expect(allocate(sessions, prices, [{ amount: 10_000, optionId: "b" }]).items.map((item) => item.paid)).toEqual([false, true]);
  expect(allocate(sessions, prices, [{ amount: 14_000, optionId: "b" }]).items.map((item) => item.received)).toEqual([4_000, 10_000]);
});
