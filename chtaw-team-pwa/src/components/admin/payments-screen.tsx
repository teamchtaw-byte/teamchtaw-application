"use client";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { api } from "@/services/api-client";
import { attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { dt, toMillimes } from "@/lib/money";
import styles from "@/components/presence.module.css";

type Pending = { id: string; student: string; kind: "SESSION" | "ACCESS"; amount: number; createdAt: string };
type Overview = { code: string; price: number | null; pending: Pending[] };
const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function PaymentsScreen() {
  const [data, setData] = useState<Overview | null>(null);
  const [image, setImage] = useState("");
  const [link, setLink] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => { setData(await api.request<Overview>("/admin/payments")); }, []);
  useEffect(() => {
    const first = setTimeout(() => void attempt(load), 0);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load().catch(() => {}); }, 10000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);
  const code = data?.code;
  useEffect(() => {
    if (!code) return;
    const url = `${window.location.origin}/pay?c=${code}`;
    void QRCode.toDataURL(url, { width: 640, margin: 2 }).then(next => { setImage(next); setLink(url); });
  }, [code]);

  const decide = async (id: string, status: "APPROVED" | "REJECTED") => {
    setBusy(id);
    await attempt(async () => { await api.request(`/admin/payments/${id}`, json("POST", { status })); }, status === "APPROVED" ? "Paiement validé." : "Paiement refusé.");
    await attempt(load);
    setBusy("");
  };

  return <div className="account-page">
    <h1>QR paiement</h1>
    <section className={styles.card} aria-labelledby="price-title">
      <h2 id="price-title">Prix d’une séance : {data?.price ? dt(data.price) : "non fixé"}</h2>
      <form className={styles.actions} onSubmit={event => { event.preventDefault(); void attempt(async () => { await api.request("/admin/session-price", json("PUT", { amount: toMillimes(price) })); setPrice(""); await load(); }, "Prix enregistré."); }}>
        <label>Nouveau prix (DT)<input type="number" inputMode="decimal" step="0.001" min="0.001" required value={price} onChange={event => setPrice(event.target.value)} /></label>
        <Button type="submit" variant="secondary">Enregistrer</Button>
      </form>
      <p className="muted small">Le nouveau prix s’applique aux séances à venir.</p>
    </section>
    <section className={styles.card} aria-labelledby="payments-title">
      <h2 id="payments-title">À approuver ({data?.pending.length ?? 0})</h2>
      {!data?.pending.length && <p className="muted">Aucun paiement en attente.</p>}
      {data?.pending.map(payment => <div key={payment.id} className={styles.row}>
        <span><strong>{payment.student}</strong><br />{payment.kind === "ACCESS" ? "Abonnement" : "Séances"} : {dt(payment.amount)}</span>
        <span className={styles.actions}>
          <Button disabled={busy === payment.id} onClick={() => void decide(payment.id, "APPROVED")}>Reçu</Button>
          <Button variant="secondary" disabled={busy === payment.id} onClick={() => void decide(payment.id, "REJECTED")}>Refuser</Button>
        </span>
      </div>)}
    </section>
    <section className={styles.card} aria-labelledby="pay-qr-title">
      <h2 id="pay-qr-title">QR à montrer à l’élève qui paie</h2>
      {image && <img className={styles.qr} src={image} alt="QR code de paiement" />}
      {link && <div className={styles.actions}><a className="btn btn-secondary" href={link}>Ouvrir le lien (test)</a></div>}
    </section>
  </div>;
}
