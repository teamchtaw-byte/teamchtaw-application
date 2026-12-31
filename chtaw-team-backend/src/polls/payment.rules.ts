export const ACCESS_FEE = 5000; // 5 DT, payés une seule fois.

// prices : du plus ancien au plus récent. Le premier prix vaut aussi pour les séances antérieures.
export function priceAt(prices: { amount: number; validFrom: Date }[], date: Date) {
  let amount = prices[0]?.amount ?? null;
  for (const price of prices) if (price.validFrom <= date) amount = price.amount;
  return amount;
}

type Price = { amount: number; validFrom: Date };
// settled : choix de l'admin pour cette séance ; absent, les sommes versées décident.
export type Billable = { optionId?: string; date: Date; settled?: boolean; amount?: number | null; decidedAt?: Date };
// Versement approuvé ; sans date, il ne règle pas les séances marquées « non payées » par l'admin.
// optionId : versement fait avec le QR de cette séance, qu'il règle en priorité.
export type Money = { amount: number; at?: Date; optionId?: string };

// Les sommes versées règlent les séances de la plus ancienne à la plus récente.
export function allocate<T extends Billable>(sessions: T[], prices: Price[], money: number | Money[]) {
  const wallet = typeof money === "number" ? [{ amount: money } as Money] : money.map((part) => ({ ...part }));
  const take = (wanted: number, after?: Date, target?: string) => {
    let taken = 0;
    for (const part of wallet) {
      if (after && !(part.at && part.at > after)) continue;
      if (target && part.optionId !== target) continue;
      const used = Math.min(part.amount, wanted - taken);
      part.amount -= used;
      taken += used;
    }
    return taken;
  };
  const sorted = [...sessions].sort((a, b) => a.date.getTime() - b.date.getTime());
  // D'abord, chaque versement va à la séance dont le QR a été scanné ; le surplus reste disponible.
  const reserved = sorted.map((session) => {
    const price = priceAt(prices, session.date);
    if (price === null || !session.optionId || session.settled === true) return 0;
    if (session.settled === false)
      return session.decidedAt ? take(Math.max(0, price - (session.amount ?? 0)), session.decidedAt, session.optionId) : 0;
    return take(price, undefined, session.optionId);
  });
  const items = sorted.map((session, index) => {
    const price = priceAt(prices, session.date);
    const own = reserved[index]!;
    if (session.settled === true) return { ...session, paid: true, received: session.amount ?? price ?? 0, owed: 0 };
    if (session.settled === false) {
      const before = (session.amount ?? 0) + own;
      const received = before + (price === null || !session.decidedAt ? 0 : take(Math.max(0, price - before), session.decidedAt));
      return { ...session, paid: price !== null && received >= price, received, owed: Math.max(0, (price ?? 0) - received) };
    }
    if (price === null) return { ...session, paid: false, received: 0, owed: 0 };
    // Payée seulement en entier ; sinon le reliquat reste affecté à cette séance.
    const received = own + take(price - own);
    return { ...session, paid: received >= price, received, owed: price - received };
  });
  const paid = items.filter((item) => item.paid).length;
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  // credit : argent versé qui n'a encore servi à aucune séance.
  return { items, paid, unpaid: items.length - paid, due: sum(items.map((item) => item.owed)), received: sum(items.map((item) => item.received)), credit: sum(wallet.map((part) => part.amount)) };
}

export function summarizeSessions(attended: Date[], prices: Price[], paidAmount: number) {
  const { paid, unpaid, due } = allocate(attended.map((date) => ({ date })), prices, paidAmount);
  return { paid, unpaid, due };
}
