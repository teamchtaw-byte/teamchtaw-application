"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api-client";
import { usersService } from "@/services/users.service";
import { attendanceService, type AttendanceSession, type Roster } from "@/services/attendance.service";
import { useCommunity } from "@/stores/community";
import { Avatar, attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { dt } from "@/lib/money";
import type { User } from "@/types";
import styles from "./admin-home.module.css";

type Payment = { id: string; student: string; kind: "SESSION" | "ACCESS"; amount: number; createdAt: string };
type Scan = { id: string; userId: string; optionId: string; student: string; session: string; group: string; scannedAt: string };
type Current = { session: AttendanceSession; roster: Roster; slot: Roster["slots"][number]; ongoing: boolean };
type Data = { joins: User[]; joinCount: number; payments: Payment[]; scans: Scan[]; current: Current | null };

const time = (value: string) => new Date(value).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const post = (path: string, status: string) => api.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
const marks = { PRESENT: "Présent", ABSENT: "Absent", NON_VERIFIE: "Non vérifié" } as const;

// La séance en cours, sinon la prochaine, avec la liste des élèves de son créneau.
async function currentSession(): Promise<Current | null> {
  for (const phase of ["ONGOING", "UPCOMING"]) {
    const { items } = await attendanceService.sessions({ phase, limit: "50" });
    const start = (item: AttendanceSession) => Math.min(...item.options.map(option => option.startsAt ? Date.parse(option.startsAt) : Infinity));
    const session = [...items].sort((a, b) => start(a) - start(b))[0];
    if (!session) continue;
    const roster = await attendanceService.roster(session.id);
    const slots = [...roster.slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    // Le dernier créneau déjà commencé, ou le premier à venir.
    const slot = slots.filter(item => Date.parse(item.startsAt) <= Date.now()).pop() ?? slots[0];
    if (slot) return { session, roster, slot, ongoing: phase === "ONGOING" };
  }
  return null;
}

async function loadHome(): Promise<Data> {
  const [members, payments, presence, current] = await Promise.all([
    usersService.members("page=1&order=recent&status=PENDING"),
    api.request<{ pending: Payment[] }>("/admin/payments"),
    api.request<{ pending: Scan[] }>("/admin/presence"),
    currentSession(),
  ]);
  return { joins: members.items, joinCount: members.counts.PENDING, payments: payments.pending, scans: presence.pending, current };
}

export function AdminHome() {
  const review = useCommunity(state => state.review);
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    try { setData(await loadHome()); setFailed(false); }
    catch { setFailed(true); }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 10000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  const act = async (id: string, action: () => Promise<unknown>, message: string) => {
    setBusy(id);
    await attempt(async () => { await action(); }, message);
    await load();
    setBusy("");
  };
  const buttons = (id: string, accept: string, onAccept: () => void, onRefuse: () => void) => <span className={styles.actions}>
    <Button size="sm" disabled={busy === id} onClick={onAccept}>{accept}</Button>
    <Button size="sm" variant="secondary" disabled={busy === id} onClick={onRefuse}>Refuser</Button>
  </span>;

  if (!data) return <div className="account-page"><h1>Accueil</h1><p role="status" className="muted">{failed ? "Actualisation impossible." : "Chargement…"}</p>{failed && <Button variant="secondary" onClick={() => void load()}>Réessayer</Button>}</div>;
  const { joins, joinCount, payments, scans, current } = data;
  const students = current ? current.slot.students.filter(student => !current.roster.mandatoryAttendance || student.voted) : [];
  const present = students.filter(student => student.attendance === "PRESENT").length;

  // La carte qui a reçu la demande la plus récente passe en haut ; les cartes vides restent en dessous.
  const latest = (dates: string[]) => Math.max(0, ...dates.map(date => Date.parse(date) || 0));
  const box = (title: string, count: number, href: string, children: React.ReactNode) => <section key={title} className={styles.card} aria-label={title}>
    <header><h2>{title}</h2><span className={count ? styles.count : styles.zero}>{count}</span><Link href={href}>Tout voir</Link></header>
    {count ? children : <p className={styles.empty}>Aucune demande.</p>}
  </section>;

  const requests = [
    { count: joinCount, at: latest(joins.map(user => user.joinedAt)), card: box("Demandes d’inscription", joinCount, "/admin/users?status=PENDING", joins.slice(0, 5).map(user => <div key={user.id} className={styles.row}>
      <span><strong>{user.firstName} {user.lastName}</strong><small>{user.email}</small></span>
      {buttons(user.id, "Accepter",
        () => void act(user.id, () => review(user.id, "APPROVED"), "Demande acceptée."),
        () => { if (window.confirm(`Refuser la demande de ${user.firstName} ${user.lastName} ?`)) void act(user.id, () => review(user.id, "REJECTED"), "Demande refusée."); })}
    </div>)) },
    { count: payments.length, at: latest(payments.map(payment => payment.createdAt)), card: box("Paiements à confirmer", payments.length, "/admin/payments", payments.slice(0, 5).map(payment => <div key={payment.id} className={styles.row}>
      <span><strong>{payment.student}</strong><small>{payment.kind === "ACCESS" ? "Abonnement" : "Séances"} · {dt(payment.amount)}</small></span>
      {buttons(payment.id, "Reçu",
        () => void act(payment.id, () => post(`/admin/payments/${payment.id}`, "APPROVED"), "Paiement validé."),
        () => void act(payment.id, () => post(`/admin/payments/${payment.id}`, "REJECTED"), "Paiement refusé."))}
    </div>)) },
    { count: scans.length, at: latest(scans.map(scan => scan.scannedAt)), card: box("Présences à confirmer", scans.length, "/admin/presence", scans.slice(0, 5).map(scan => <div key={scan.id} className={styles.row}>
      <span><strong>{scan.student}</strong><small>{scan.session} · scanné {time(scan.scannedAt)}</small></span>
      {buttons(scan.id, "Présent",
        () => void act(scan.id, () => post(`/admin/presence/${scan.id}`, "APPROVED"), "Présence confirmée."),
        () => void act(scan.id, () => post(`/admin/presence/${scan.id}`, "REJECTED"), "Scan refusé."))}
    </div>)) },
  ].sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || b.at - a.at);

  return <div className={`account-page ${styles.page}`}>
    <h1>Accueil</h1>
    {failed && <p role="alert" className="small muted">Actualisation impossible, les données affichées peuvent être anciennes.</p>}
    {requests.map(request => request.card)}
    <section className={styles.card} aria-label="Séance">
      {current ? <>
        <header><h2>{current.ongoing ? "Séance en cours" : "Prochaine séance"}</h2><Link href={`/admin/attendance/${current.session.id}?slot=${current.slot.id}`}>Pointage</Link></header>
        <p className={styles.session}><strong>{current.session.question}</strong><small>{current.session.group.name} · {time(current.slot.startsAt)}</small><small>{students.length} élève{students.length > 1 ? "s" : ""} · {present} présent{present > 1 ? "s" : ""}</small></p>
        {students.map(student => <div key={student.user.id} className={styles.student}>
          <Avatar user={student.user} />
          <strong>{student.user.firstName} {student.user.lastName}</strong>
          <span data-mark={scans.some(scan => scan.userId === student.user.id && scan.optionId === current.slot.id) && student.attendance === "NON_VERIFIE" ? "SCAN" : student.attendance}>
            {scans.some(scan => scan.userId === student.user.id && scan.optionId === current.slot.id) && student.attendance === "NON_VERIFIE" ? "A scanné" : marks[student.attendance]}
          </span>
        </div>)}
        {!students.length && <p className={styles.empty}>Aucun élève inscrit pour le moment.</p>}
      </> : <><header><h2>Séance</h2></header><p className={styles.empty}>Aucune séance en cours ou à venir.</p></>}
    </section>
  </div>;
}
