"use client";
import { useState } from "react";
import { Eye } from "lucide-react";
import { api } from "@/services/api-client";
import { attempt } from "@/components/shared";
import { Modal } from "@/components/ui/dialog";
import { useCopy } from "@/lib/i18n";
import styles from "./message-views.module.css";

type Member = { id: string; name: string };
type Views = { seen: Member[]; notSeen: Member[] };

// Réservé à l'admin : qui a vu ce message, et qui ne l'a pas encore vu.
export function MessageViews({ groupId, messageId }: { groupId: string; messageId: string }) {
  const { t } = useCopy();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Views | null>(null);
  const show = () => {
    setData(null);
    setOpen(true);
    void attempt(async () => { setData(await api.request<Views>(`/groups/${groupId}/messages/${messageId}/views`)); });
  };
  const list = (title: string, members: Member[]) => <section>
    <h3>{title} ({members.length})</h3>
    {members.length ? <ul>{members.map(member => <li key={member.id}>{member.name}</li>)}</ul> : <p className="muted small">{t("Personne")}</p>}
  </section>;
  return <>
    <button type="button" className={styles.trigger} aria-label={t("Voir les vues")} title={t("Voir les vues")} onClick={event => { event.stopPropagation(); show(); }}>
      <Eye size={16} aria-hidden="true" />
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title={t("Vues du message")}>
      <div className={styles.lists} onClick={event => event.stopPropagation()}>
        {!data ? <p role="status" className="muted">{t("Chargement…")}</p> : <>
          {list(t("Vu par"), data.seen)}
          {list(t("Pas encore vu"), data.notSeen)}
        </>}
      </div>
    </Modal>
  </>;
}
