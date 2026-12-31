"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Check, ChevronLeft, UserPlus, Users, X } from "lucide-react";
import { useCommunity } from "@/stores/community";
import { useCopy, currentLanguage } from "@/lib/i18n";
import { api } from "@/services/api-client";
import { Avatar, attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { StudentSchool } from "@/components/student-school";
import { dt, toMillimes } from "@/lib/money";
import type { User } from "@/types";
import { Assignment, DecisionHistory, MemberGroups, MemberStatus } from "./requests-panel";
import styles from "./member-detail.module.css";

type Attendance = "PRESENT" | "ABSENT" | "NON_VERIFIE";
type Session = {
  pollId: string; optionId: string; title: string; group: string; label: string; room: string | null; startsAt: string | null;
  attendance: Attendance; version: number; participantVersion?: number; canMark: boolean; payment: "PAID" | "UNPAID" | "NONE"; amount: number;
};
type File = { user: User; access?: { fee: number; paid: boolean }; sessions: Session[]; totals: { paid: number; unpaid: number; due: number; received: number; credit: number } };
const json = (body: unknown) => ({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// La coche n'apparaît que si la somme affichée diffère de la somme enregistrée.
function Amount({ saved, busy, save }: { saved: string; busy: boolean; save: (value: string) => void }) {
  const { text: copy } = useCopy();
  const [value, setValue] = useState(saved);
  return <form className={styles.amount} onSubmit={event => { event.preventDefault(); save(value); }}>
    <label>
      <span>{copy("Montant payé")}</span>
      <input inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,3})?" required maxLength={8} value={value} disabled={busy}
        onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} />
      <span aria-hidden="true">DT</span>
    </label>
    {value !== saved && <button type="submit" disabled={busy} aria-label={copy("Enregistrer")}><Check size={18} aria-hidden="true" /></button>}
  </form>;
}

export function MemberDetail({ id }: { id: string }) {
  const { text: copy } = useCopy();
  const store = useCommunity();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<"groups" | "assign" | "ban" | "access" | "APPROVED" | "REJECTED" | null>(null);
  const load = useCallback(async () => {
    try { setFile(await api.request<File>(`/admin/members/${id}`)); setFailed(""); }
    catch (error) { setFailed(error instanceof Error ? error.message : "Actualisation impossible."); }
  }, [id]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);

  // Un changement de statut, puis relecture de la fiche pour afficher l'état réel.
  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    const done = await attempt(action, copy(success));
    await load();
    setBusy(false);
    return done;
  };

  const back = <Link href="/admin/users" className={styles.back}><ChevronLeft size={20} aria-hidden="true" />{copy("Membres")}</Link>;
  if (!file) return <div className={styles.page}>{back}{failed
    ? <><p className="error" role="alert">{copy(failed)}</p><Button variant="secondary" onClick={() => void load()}>{copy("Réessayer")}</Button></>
    : <p role="status">{copy("Chargement…")}</p>}</div>;

  const cached = store.users.find(item => item.id === id);
  // Le magasin reflète les changements faits ici (lycée, statut) ; le téléphone vient de la fiche.
  const user: User = { ...file.user, ...cached, phone: file.user.phone };
  const groups = store.groups.filter(group => group.memberIds.includes(id)).map(group => group.name).join(", ");
  const locale = currentLanguage() === "en" ? "en-GB" : "fr-FR";

  const mark = (session: Session, status: Attendance) => run(() => api.request(`/polls/${session.pollId}/attendance`, json({
    entries: [{ userId: id, optionId: session.optionId, status, version: session.version,
      ...(session.participantVersion === undefined ? {} : { participantVersion: session.participantVersion }) }],
  })), "Présence enregistrée.");
  const saveAmount = (session: Session, value: string) => {
    const amount = toMillimes(value);
    if (!value.trim() || !Number.isInteger(amount) || amount < 0 || amount > 1_000_000) return;
    void run(() => api.request(`/admin/members/${id}/sessions/${session.optionId}/payment`, json({ amount })), "Paiement enregistré.");
  };
  const pay = (session: Session, paid: boolean) => run(() => api.request(`/admin/members/${id}/sessions/${session.optionId}/payment`, json({ paid })), "Paiement enregistré.");

  return <div className={styles.page}>
    {back}
    <section className={styles.card}>
      <div className={styles.identity}>
        <Avatar user={user} size="large-avatar" />
        <div>
          <h1>{user.firstName} {user.lastName}</h1>
          <MemberStatus user={user} />
        </div>
      </div>
      <dl className={styles.facts}>
        <div><dt>{copy("Téléphone")}</dt><dd>{user.phone ? <a href={`tel:${user.phone}`}>{user.phone}</a> : copy("Non renseigné")}</dd></div>
        <div><dt>{copy("Email")}</dt><dd>{user.email}</dd></div>
        <div><dt>{copy("Date de demande")}</dt><dd>{new Date(user.joinedAt).toLocaleDateString(locale)}</dd></div>
        <div><dt>{copy("Groupes")}</dt><dd>{groups || copy("Aucun groupe")}</dd></div>
        <div><dt>{copy("Présentation")}</dt><dd>{user.bio || copy("Non renseignée")}</dd></div>
      </dl>
      <StudentSchool user={user} editable />
    </section>

    <section className={styles.actions} aria-label={copy("Actions")}>
      {user.status === "PENDING" && <>
        <Button disabled={busy} onClick={() => setModal("APPROVED")}><Check size={16} aria-hidden="true" />{copy("Accepter")}</Button>
        <Button variant="destructive" disabled={busy} onClick={() => setModal("REJECTED")}><X size={16} aria-hidden="true" />{copy("Refuser")}</Button>
      </>}
      {user.status === "APPROVED" && <>
        <Button variant="secondary" onClick={() => setModal("groups")}><Users size={16} aria-hidden="true" />{copy("Voir les groupes")}</Button>
        <Button variant="secondary" onClick={() => setModal("assign")}><UserPlus size={16} aria-hidden="true" />{copy("Affecter à un groupe")}</Button>
        <Button variant="destructive" disabled={busy} onClick={() => setModal("ban")}><Ban size={16} aria-hidden="true" />{copy("Bannir")}</Button>
      </>}
    </section>

    {file.access && <section className={styles.card} aria-labelledby="member-access">
      <header className={styles.access}>
        <h2 id="member-access">{copy("Abonnement à l’application")} · {dt(file.access.fee)}</h2>
        <span className={styles.badge} data-paid={file.access.paid}>{copy(file.access.paid ? "Payé" : "Non payé")}</span>
      </header>
      {!file.access.paid && <Button disabled={busy} onClick={() => setModal("access")}><Check size={16} aria-hidden="true" />{copy("Confirmer le paiement")}</Button>}
    </section>}

    <section className={styles.card} aria-labelledby="member-sessions">
      <h2 id="member-sessions">{copy("Séances")} ({file.sessions.length})</h2>
      <div className={styles.totals}>
        <p data-tone="paid"><strong>{dt(file.totals.received || 0)}</strong><span>{copy("Montant payé")}</span></p>
        <p data-tone={file.totals.due ? "due" : undefined}><strong>{dt(file.totals.due)}</strong><span>{copy("Reste dû")}</span></p>
        <p><strong>{file.totals.paid} / {file.totals.paid + file.totals.unpaid}</strong><span>{copy("Séances payées")}</span></p>
      </div>
      {file.totals.credit > 0 && <p className="small muted">{copy("dont avance")} : {dt(file.totals.credit)}</p>}
      {!file.sessions.length && <p className="muted">{copy("Aucune séance affectée.")}</p>}
      <ul className={styles.sessions}>
        {file.sessions.map(session => <li key={session.optionId}>
          <header>
            <div>
              <strong>{session.title}</strong>
              <span>{session.startsAt ? new Date(session.startsAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : session.label} · {session.group}{session.room ? ` · ${session.room}` : ""}</span>
            </div>
            {session.payment !== "NONE" && <span className={styles.badge} data-paid={session.payment === "PAID"}>{copy(session.payment === "PAID" ? "Payé" : "Non payé")}</span>}
          </header>
          <span className={styles.label}>{copy("Présence")}</span>
          <div className={styles.segments} role="group" aria-label={`${copy("Présence")} · ${session.title}`}>
            {([["PRESENT", "Présent"], ["ABSENT", "Absent"], ["NON_VERIFIE", "Non vérifié"]] as const).map(([value, label]) =>
              <button key={value} type="button" data-value={value} aria-pressed={session.attendance === value} disabled={busy || !session.canMark}
                onClick={() => { if (session.attendance !== value) void mark(session, value); }}>{copy(label)}</button>)}
          </div>
          {!session.canMark && <span className="tiny muted">{copy("Présence modifiable à partir de l’heure de début.")}</span>}
          <span className={styles.label}>{copy("Paiement")}</span>
          <div className={styles.segments} role="group" aria-label={`${copy("Paiement")} · ${session.title}`}>
            <button type="button" data-value="PRESENT" aria-pressed={session.payment === "PAID"} disabled={busy} onClick={() => { if (session.payment !== "PAID") void pay(session, true); }}>{copy("Payé")}</button>
            <button type="button" data-value="ABSENT" aria-pressed={session.payment === "UNPAID"} disabled={busy} onClick={() => { if (session.payment !== "UNPAID") void pay(session, false); }}>{copy("Non payé")}</button>
          </div>
          <Amount key={session.amount} saved={String((session.amount || 0) / 1000)} busy={busy} save={value => saveAmount(session, value)} />
        </li>)}
      </ul>
    </section>

    <section className={styles.card}><DecisionHistory userId={id} /></section>

    {modal === "groups" && <MemberGroups userId={id} close={() => setModal(null)} />}
    {modal === "assign" && <Assignment user={user} close={() => setModal(null)} />}
    {(modal === "APPROVED" || modal === "REJECTED") && <Modal open onClose={() => { if (!busy) setModal(null); }} title={copy(modal === "APPROVED" ? "Accepter cette demande ?" : "Refuser cette demande ?")}>
      <p>{user.firstName} {user.lastName} · {user.email}</p>
      <p>{copy("Cette décision est définitive dans le parcours actuel.")}</p>
      <div className="row wrap">
        <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>{copy("Annuler")}</Button>
        <Button disabled={busy} onClick={async () => {
          const status = modal;
          const done = await run(() => store.review(id, status), status === "APPROVED" ? "Demande acceptée · Ajout au groupe général" : "Demande refusée");
          if (done) setModal(status === "APPROVED" ? "assign" : null);
        }}>{copy(busy ? "Enregistrement…" : "Confirmer la décision")}</Button>
      </div>
    </Modal>}
    {modal === "access" && file.access && <Modal open onClose={() => { if (!busy) setModal(null); }} title={copy("Confirmer le paiement de l’abonnement ?")}>
      <p><strong>{user.firstName} {user.lastName}</strong> · {dt(file.access.fee)}</p>
      <div className="row wrap">
        <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>{copy("Annuler")}</Button>
        <Button disabled={busy} onClick={async () => {
          await run(() => api.request(`/admin/members/${id}/access`, { method: "POST" }), "Paiement enregistré.");
          setModal(null);
        }}>{copy(busy ? "Enregistrement…" : "Oui, payé")}</Button>
      </div>
    </Modal>}
    {modal === "ban" && <Modal open onClose={() => { if (!busy) setModal(null); }} title={copy("Bannir et supprimer ce compte ?")}>
      <p><strong>{user.firstName} {user.lastName}</strong><br />{user.email}</p>
      <p>{copy("Le compte et ses données associées seront définitivement supprimés. Le membre sera retiré de tous les groupes et ses sessions seront déconnectées. Cette action est irréversible.")}</p>
      <div className="row wrap">
        <Button variant="secondary" disabled={busy} onClick={() => setModal(null)}>{copy("Annuler")}</Button>
        <Button variant="destructive" disabled={busy} onClick={async () => {
          setBusy(true);
          const done = await attempt(() => store.ban(id), copy("Compte supprimé et membre retiré de tous les groupes."));
          setBusy(false);
          if (done) router.replace("/admin/users");
        }}><Ban size={16} aria-hidden="true" />{copy(busy ? "Suppression…" : "Bannir et supprimer")}</Button>
      </div>
    </Modal>}
  </div>;
}
