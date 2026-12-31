"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api-client";
import { attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import styles from "@/components/presence.module.css";

type Scan = { id: string; student: string; session: string; group: string; startsAt: string; scannedAt: string };
type Overview = { pending: Scan[] };
const time = (value: string) => new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const json = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function PresenceScreen() {
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setData(await api.request<Overview>("/admin/presence"));
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void attempt(load), 0);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load().catch(() => {}); }, 10000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);
  const decide = async (id: string, status: "APPROVED" | "REJECTED") => {
    setBusy(id);
    await attempt(async () => { await api.request(`/admin/presence/${id}`, json("POST", { status })); }, status === "APPROVED" ? "Présence confirmée." : "Scan refusé.");
    await attempt(load);
    setBusy("");
  };

  return <div className="account-page">
    <h1>Présences à confirmer</h1>
    <p className="muted">Les QR de chaque séance sont dans <Link href="/admin/sessions">Séances et QR</Link>.</p>
    <section className={styles.card} aria-labelledby="pending-title">
      <h2 id="pending-title">À approuver ({data?.pending.length ?? 0})</h2>
      {!data?.pending.length && <p className="muted">Aucun scan en attente.</p>}
      {data?.pending.map(scan => <div key={scan.id} className={styles.row}>
        <span><strong>{scan.student}</strong><br />{scan.session} · {scan.group}<br /><span className="muted">Séance {time(scan.startsAt)} · scanné {time(scan.scannedAt)}</span></span>
        <span className={styles.actions}>
          <Button disabled={busy === scan.id} onClick={() => void decide(scan.id, "APPROVED")}>Présent</Button>
          <Button variant="secondary" disabled={busy === scan.id} onClick={() => void decide(scan.id, "REJECTED")}>Refuser</Button>
        </span>
      </div>)}
    </section>
  </div>;
}
