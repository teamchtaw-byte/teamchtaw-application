"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { api } from "@/services/api-client";
import { attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { dt } from "@/lib/money";
import styles from "@/components/presence.module.css";

export type SessionRow = {
  optionId: string; pollId: string; title: string; group: string; label: string; room: string | null;
  startsAt: string | null; state: "ACTIVE" | "CANCELLED" | "DELETED"; voted: number; present: number;
};
type Student = {
  userId: string; name: string; voted: boolean; attendance: "PRESENT" | "ABSENT" | "NON_VERIFIE"; scanId: string | null;
  payment: "PAID" | "UNPAID" | "NONE"; received: number; pending: { id: string; amount: number } | null;
};
type Detail = SessionRow & { codes: { presence: string; payment: string } | null; students: Student[] };
type Page = { items: SessionRow[]; nextCursor: string | null };

export const sessionDate = (value: string | null) => value
  ? new Date(value).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
  : "Date non précisée";
export const sessionCounts = (row: SessionRow) => `${row.voted} voté${row.voted > 1 ? "s" : ""} · ${row.present} présent${row.present > 1 ? "s" : ""}`;
const states = { ACTIVE: "", CANCELLED: "Annulée", DELETED: "Supprimée" };
const marks = { PRESENT: "Présent", ABSENT: "Absent", NON_VERIFIE: "Non vérifié" };
const post = (path: string, status: string) => api.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });

// Historique : toutes les séances, de la plus récente à la plus ancienne.
export function SessionsScreen() {
  const [data, setData] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState("");
  const load = useCallback(async (cursor?: string) => {
    setBusy(true);
    await attempt(async () => {
      const page = await api.request<Page>(`/admin/sessions?limit=20${date ? `&date=${date}` : ""}${cursor ? `&cursor=${cursor}` : ""}`);
      setData(previous => cursor && previous ? { ...page, items: [...previous.items, ...page.items] } : page);
    });
    setBusy(false);
  }, [date]);
  useEffect(() => { const first = setTimeout(() => void load(), 0); return () => clearTimeout(first); }, [load]);

  return <div className="account-page">
    <h1>Séances et QR</h1>
    <div className={`${styles.card} ${styles.actions}`}>
      <label>Filtrer par date<input type="date" value={date} onChange={event => { setData(null); setDate(event.target.value); }} /></label>
      {date && <Button variant="secondary" onClick={() => { setData(null); setDate(""); }}>Toutes les dates</Button>}
    </div>
    <section className={styles.card} aria-label="Historique des séances">
      {!data && <p role="status" className="muted">Chargement…</p>}
      {data && !data.items.length && <p className="muted">{date ? "Aucune séance à cette date." : "Aucune séance."}</p>}
      {data?.items.map(row => <div key={row.optionId} className={styles.row}>
        <span><strong>{row.title}</strong>{states[row.state] && <em> · {states[row.state]}</em>}<br />{sessionDate(row.startsAt)}<br /><span className="muted">{row.group} · {sessionCounts(row)}</span></span>
        <Link className="btn btn-secondary" href={`/admin/sessions/${row.optionId}`}>Voir plus</Link>
      </div>)}
      {data?.nextCursor && <Button variant="secondary" disabled={busy} onClick={() => void load(data.nextCursor!)}>Voir les séances plus anciennes</Button>}
    </section>
  </div>;
}

function Qr({ title, path, code, file }: { title: string; path: "/scan" | "/pay"; code: string; file: string }) {
  const [image, setImage] = useState("");
  const [link, setLink] = useState("");
  useEffect(() => {
    const url = `${window.location.origin}${path}?c=${code}`;
    void QRCode.toDataURL(url, { width: 640, margin: 2 }).then(next => { setImage(next); setLink(url); });
  }, [path, code]);
  return <section className={styles.card} aria-label={title}>
    <h2>{title}</h2>
    {image && <img className={styles.qr} src={image} alt={title} />}
    {image && <div className={styles.actions}>
      <a className="btn btn-primary" href={image} download={file}>Télécharger</a>
      <a className="btn btn-secondary" href={link}>Ouvrir le lien (test)</a>
    </div>}
  </section>;
}

// Une séance : ses deux QR, et pour chaque élève le vote, la présence et le paiement.
export function SessionScreen({ optionId }: { optionId: string }) {
  const [data, setData] = useState<Detail | null>(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => { setData(await api.request<Detail>(`/admin/sessions/${optionId}`)); }, [optionId]);
  useEffect(() => {
    const first = setTimeout(() => void attempt(load), 0);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load().catch(() => {}); }, 10000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);
  const decide = async (id: string, path: string, status: "APPROVED" | "REJECTED", message: string) => {
    setBusy(id);
    await attempt(async () => { await post(path, status); }, message);
    await attempt(load);
    setBusy("");
  };

  if (!data) return <div className="account-page"><h1>Séance</h1><p role="status" className="muted">Chargement…</p></div>;
  const paid = data.students.filter(student => student.payment === "PAID").length;
  const unpaid = data.students.filter(student => student.payment === "UNPAID").length;
  return <div className="account-page">
    <h1>{data.title}</h1>
    <p>{sessionDate(data.startsAt)} · {data.group}{data.room ? ` · ${data.room}` : ""}{states[data.state] ? ` · ${states[data.state]}` : ""}</p>
    <p className="muted">{sessionCounts(data)} · {paid} payé{paid > 1 ? "s" : ""} · {unpaid} non payé{unpaid > 1 ? "s" : ""}</p>
    <p><Link href="/admin/sessions">Toutes les séances</Link>{data.state === "ACTIVE" && <> · <Link href={`/admin/attendance/${data.pollId}?slot=${data.optionId}`}>Pointage</Link></>}</p>
    {data.codes && <>
      <Qr title="QR de présence" path="/scan" code={data.codes.presence} file="qr-presence.png" />
      <Qr title="QR de paiement" path="/pay" code={data.codes.payment} file="qr-paiement.png" />
    </>}
    <section className={styles.card} aria-label="Élèves">
      <h2>Élèves ({data.students.length})</h2>
      {!data.students.length && <p className="muted">Aucun élève pour le moment.</p>}
      {data.students.map(student => <div key={student.userId} className={styles.row}>
        <span>
          <strong><Link href={`/admin/users/${student.userId}`}>{student.name}</Link></strong><br />
          {student.voted ? "A voté" : "Sans vote"} · {student.scanId ? "A scanné" : marks[student.attendance]}<br />
          <span className="muted">{student.payment === "PAID" ? `Payé (${dt(student.received)})` : student.payment === "UNPAID" ? `Non payé${student.received ? ` (reçu ${dt(student.received)})` : ""}` : "Rien à payer"}</span>
        </span>
        {(student.scanId || student.pending) && <span className={styles.actions}>
          {student.scanId && <>
            <Button size="sm" disabled={busy === student.scanId} onClick={() => void decide(student.scanId!, `/admin/presence/${student.scanId}`, "APPROVED", "Présence confirmée.")}>Présent</Button>
            <Button size="sm" variant="secondary" disabled={busy === student.scanId} onClick={() => void decide(student.scanId!, `/admin/presence/${student.scanId}`, "REJECTED", "Scan refusé.")}>Refuser le scan</Button>
          </>}
          {student.pending && <>
            <Button size="sm" disabled={busy === student.pending.id} onClick={() => void decide(student.pending!.id, `/admin/payments/${student.pending!.id}`, "APPROVED", "Paiement validé.")}>Reçu {dt(student.pending.amount)}</Button>
            <Button size="sm" variant="secondary" disabled={busy === student.pending.id} onClick={() => void decide(student.pending!.id, `/admin/payments/${student.pending!.id}`, "REJECTED", "Paiement refusé.")}>Refuser le paiement</Button>
          </>}
        </span>}
      </div>)}
    </section>
  </div>;
}
