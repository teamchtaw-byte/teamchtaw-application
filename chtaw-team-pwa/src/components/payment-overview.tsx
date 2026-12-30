"use client";
import { useEffect, useState } from "react";
import { api } from "@/services/api-client";
import { dt, type PaymentSummary } from "@/lib/money";
import styles from "./presence.module.css";

export function PaymentOverview() {
  const [data, setData] = useState<PaymentSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    api.request<PaymentSummary>("/payments/me")
      .then(next => { if (active && next?.sessions) setData(next); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  return <>
    {failed && <p role="alert" className="small muted">Paiements indisponibles pour le moment.</p>}
    {data && <section className={styles.stats} aria-label="Mes paiements">
      <h2>Mes paiements</h2>
      <div className={styles.stat}><span>Payées</span><strong>{data.sessions.paid}</strong><small>séances</small></div>
      <div className={styles.stat} data-alert={data.sessions.unpaid > 0}><span>Non payées</span><strong>{data.sessions.unpaid}</strong>
        <small>{data.sessions.pending > 0 ? `${dt(data.sessions.pending)} en attente` : data.sessions.due > 0 ? `reste ${dt(data.sessions.due)}` : "séances"}</small>
      </div>
      <div className={styles.stat} data-alert={!data.access.paid}><span>Abonnement</span>
        <strong>{data.access.paid ? "Payé" : data.access.pending ? "En attente" : "Non payé"}</strong>
        <small>{!data.access.paid && data.access.remaining < data.access.fee ? `reste ${dt(data.access.remaining)}` : dt(data.access.fee)}</small>
      </div>
    </section>}
  </>;
}
