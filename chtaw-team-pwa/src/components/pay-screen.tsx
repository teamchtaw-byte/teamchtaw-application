"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { attempt } from "@/components/shared";
import { useCommunity } from "@/stores/community";
import { api } from "@/services/api-client";
import { dt, toMillimes, type PaymentScan, type PaymentSummary } from "@/lib/money";
import styles from "./presence.module.css";

type Kind = "SESSION" | "ACCESS";

function Question({ kind, title, due, pending, send }: { kind: Kind; title: string; due: number; pending: number; send: (kind: Kind, amount: number) => Promise<void> }) {
  const [partial, setPartial] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const pay = async (amount: number) => { setBusy(true); await send(kind, amount); setBusy(false); };
  return <section className={styles.card} aria-label={title}>
    <h2>{title}</h2>
    {pending > 0 ? <p>{dt(pending)} : en attente de l’accord de l’admin.</p> : <>
      <p>Reste à payer : <strong>{dt(due)}</strong>. Avez-vous payé le montant complet ?</p>
      {!partial ? <div className={styles.actions}>
        <Button disabled={busy} onClick={() => void pay(due)}>Oui, {dt(due)}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => setPartial(true)}>Non</Button>
      </div> : <form className={styles.actions} onSubmit={event => { event.preventDefault(); void pay(toMillimes(value)); }}>
        <label>Combien avez-vous payé (DT) ?<input type="number" inputMode="decimal" step="0.001" min="0.001" required value={value} onChange={event => setValue(event.target.value)} /></label>
        <Button type="submit" disabled={busy}>Envoyer</Button>
      </form>}
    </>}
  </section>;
}

// Les séances se règlent de la plus ancienne à la plus récente : en toucher une coche aussi les précédentes.
function Sessions({ sessions, send }: { sessions: PaymentScan["unpaid"]; send: (kind: Kind, amount: number) => Promise<void> }) {
  const [count, setCount] = useState(sessions.length);
  const [other, setOther] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const total = sessions.slice(0, count).reduce((sum, session) => sum + session.amount, 0);
  const pay = async (amount: number) => { setBusy(true); await send("SESSION", amount); setBusy(false); };
  return <section className={styles.card} aria-label="Séances à payer">
    <h2>Quelles séances payez-vous ?</h2>
    <ul className={styles.sessions}>
      {sessions.map((session, index) => <li key={session.optionId}>
        <button type="button" aria-pressed={index < count} disabled={busy} onClick={() => setCount(index + 1 === count ? index : index + 1)}>
          <span className={styles.tick} aria-hidden="true">{index < count ? "✓" : ""}</span>
          <span><strong>{session.title}</strong><small>{new Date(session.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}</small></span>
          <b>{dt(session.amount)}</b>
        </button>
      </li>)}
    </ul>
    <p className="small muted">Les séances les plus anciennes sont réglées en premier.</p>
    {!other ? <div className={styles.actions}>
      <Button disabled={busy || !total} onClick={() => void pay(total)}>J’ai payé {dt(total)}</Button>
      <Button variant="secondary" disabled={busy} onClick={() => setOther(true)}>Autre montant</Button>
    </div> : <form className={styles.actions} onSubmit={event => { event.preventDefault(); void pay(toMillimes(value)); }}>
      <label>Combien avez-vous payé (DT) ?<input type="number" inputMode="decimal" step="0.001" min="0.001" required value={value} onChange={event => setValue(event.target.value)} /></label>
      <Button type="submit" disabled={busy}>Envoyer</Button>
    </form>}
  </section>;
}

export function PayScreen() {
  const signedIn = useCommunity(state => Boolean(state.session));
  const [code] = useState(() => typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("c") ?? "");
  const [data, setData] = useState<PaymentScan | null>(null);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    if (!signedIn) return;
    if (!code) return;
    api.request<PaymentScan>("/payments/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) })
      .then(setData).catch(reason => setFailure(reason instanceof Error ? reason.message : "Paiements indisponibles."));
  }, [signedIn, code]);
  const send = useCallback(async (kind: Kind, amount: number) => {
    await attempt(async () => {
      const summary = await api.request<PaymentSummary>("/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, kind, amount }) });
      setData(previous => previous && { ...previous, ...summary });
    }, "Envoyé à l’admin.");
  }, [code]);

  return <main className={styles.scan}>
    <BrandLogo />
    <h1>Paiement</h1>
    {!code ? <p>Scannez le QR code de paiement présenté par l’admin.</p>
      : !signedIn ? <><p>Connectez-vous, puis scannez à nouveau le QR.</p><Link className="btn btn-primary" href="/login">Se connecter</Link></>
      : failure ? <p role="alert">{failure}</p>
      : !data ? <p role="status">Chargement…</p>
      : <>
        {data.presence && <p role="status" className={styles.present}>✓ Présence enregistrée : <strong>{data.presence.session}</strong></p>}
        {!data.access.paid && <Question kind="ACCESS" title={`Abonnement ${dt(data.access.fee)}`} due={data.access.remaining} pending={data.access.pending} send={send} />}
        {data.sessions.pending === 0 && data.unpaid.length > 0 ? <Sessions sessions={data.unpaid} send={send} />
          : data.sessions.pending > 0 || data.sessions.due > 0 ? <Question kind="SESSION" title={`Séances (${data.sessions.unpaid} non payées)`} due={data.sessions.due} pending={data.sessions.pending} send={send} />
          : data.sessions.price !== null ? <Question kind="SESSION" title="Payer une séance" due={data.sessions.price} pending={0} send={send} />
          : <p>L’admin n’a pas encore fixé le prix d’une séance.</p>}
      </>}
    {signedIn && <Link href="/app">Retour à l’accueil</Link>}
  </main>;
}
