// Les montants circulent en millimes (1 DT = 1000).
export const dt = (millimes: number) => `${(millimes / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} DT`;
export const toMillimes = (value: string) => Math.round(Number(value.replace(",", ".")) * 1000);
export type PaymentScan = PaymentSummary & {
  presence: { session: string; startsAt: string } | null;
  session: { optionId: string; title: string; date: string; price: number | null; due: number; paid: boolean; pending: number };
};
export type PaymentSummary = {
  sessions: { paid: number; unpaid: number; due: number; pending: number; price: number | null };
  access: { fee: number; paid: boolean; remaining: number; pending: number };
};
