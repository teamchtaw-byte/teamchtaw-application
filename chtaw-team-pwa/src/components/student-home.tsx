"use client";
import Link from "next/link";
import { useState } from "react";
import { pendingScan } from "@/lib/presence-scan";
import { PaymentOverview } from "./payment-overview";
import { ArrowRight, ChevronRight } from "lucide-react";
import { NextSession } from "./next-session";
import { useCommunity } from "@/stores/community";
import { useNotifications } from "@/stores/notifications";
import { useCopy } from "@/lib/i18n";
import { Avatar } from "./shared";
import { Button } from "./ui/button";
import styles from "./student-home.module.css";

export function StudentHome() {
  const store = useCommunity();
  const inbox = useNotifications();
  const notifications = inbox.owner === store.session?.userId ? inbox.items : [];
  const { t } = useCopy();
  // Cet écran n’est rendu qu’après restauration de la session, donc toujours dans le navigateur.
  const [scanWaiting] = useState(() => Boolean(pendingScan.read()));
  const groups = store.groups.filter(group => group.memberIds.includes(store.session?.userId ?? ""));
  return <div className={`account-page student-home ${styles.page}`}>
    {/* Titre gardé pour les lecteurs d’écran, sans prendre de place. */}
    <h1 className={styles.srOnly}>{t("Accueil")}</h1>
    {scanWaiting && <Link className={styles.book} href="/scan"><span>{t("Terminer mon scan de présence")}</span><ArrowRight size={19} aria-hidden="true" /></Link>}
    <NextSession />
    <PaymentOverview />
    {store.loading && !groups.length && <p role="status" className="small muted">{t("Chargement…")}</p>}
    {store.syncErrors.groups && <div role="alert"><p>{t("Actualisation impossible.")}</p><Button variant="secondary" onClick={() => void store.sync()}>{t("Réessayer")}</Button></div>}
    {[true, false].map(isGeneral => {
      const rows = groups.filter(group => group.isGeneral === isGeneral);
      if (!rows.length) return null;
      return <section key={String(isGeneral)} className={styles.section} aria-labelledby={isGeneral ? "public-group-heading" : "private-groups-heading"}>
        <h2 id={isGeneral ? "public-group-heading" : "private-groups-heading"} className={styles.caption}>{t(isGeneral ? "GROUPE PUBLIC" : "GROUPES PRIVÉS")}<span>{rows.length}</span></h2>
        <div className={styles.list}>{rows.map(group => {
          const unread = notifications.filter(item => item.groupId === group.id && !item.readAt && (item.type === "MESSAGE" || item.type === "MENTION")).length;
          return <Link key={group.id} className={styles.group} href={`/app/groups/${group.id}`}>
            <Avatar group={group} />
            <span className={styles.name}><strong>{group.isGeneral ? "Team Chtaw" : group.name}</strong><span>{group.isGeneral ? t("Groupe général · Toute la communauté") : t("{count} membres", { count: group.memberIds.length })}</span></span>
            {unread > 0 && <span className={styles.unread} role="status" aria-label={t("Messages non lus")}>{unread > 9 ? "9+" : unread}</span>}
            <ChevronRight size={18} className={styles.arrow} aria-hidden="true" />
          </Link>;
        })}</div>
      </section>;
    })}
    {!store.loading && !store.syncErrors.groups && !groups.length && <p className={`small muted ${styles.empty}`}>{t("Vous n’appartenez encore à aucun groupe.")}</p>}
  </div>;
}
