"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import { calendarService, type SessionCalendarEntry } from "@/services/calendar.service";
import { useCommunity } from "@/stores/community";
import { useCopy } from "@/lib/i18n";
import styles from "./student-home.module.css";

type Next = { title: string; start: Date; group: string };

// La première séance réservée qui n'est pas encore terminée.
export function nextSession(entries: SessionCalendarEntry[], now = Date.now()): Next | null {
  return entries
    .filter(entry => entry.status !== "CANCELLED")
    .flatMap(entry => entry.slots.flatMap(slot => slot.startsAt && new Date(slot.endsAt ?? slot.startsAt).getTime() >= now
      ? [{ title: entry.title, start: new Date(slot.startsAt), group: entry.groups[0]?.name ?? "" }] : []))
    .sort((a, b) => a.start.getTime() - b.start.getTime())[0] ?? null;
}

export function NextSession() {
  const { t, locale } = useCopy();
  const owner = useCommunity(state => state.session?.userId);
  const polls = useCommunity(state => state.polls);
  const [next, setNext] = useState<Next | null>(null);
  useEffect(() => {
    let active = true;
    calendarService.all()
      .then(entries => { if (active) setNext(nextSession(entries)); })
      .catch(() => {});
    return () => { active = false; };
  }, [owner, polls]);
  return <section className={styles.hero} aria-label={t("Votre prochaine séance")}>
    <CalendarDays className={styles.heroArt} aria-hidden="true" />
    <p>{t("Votre prochaine séance")}</p>
    {next ? <>
      <strong>{next.start.toLocaleDateString(locale, { day: "2-digit" })}</strong>
      <span>{next.start.toLocaleDateString(locale, { weekday: "long", month: "long", year: "numeric" })}</span>
      <span>{next.start.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })} · {next.group}</span>
    </> : <span className={styles.heroEmpty}>{t("Aucune séance réservée.")}</span>}
    <Link className={styles.heroButton} href="/app/calendar">{t("Réservez votre séance")}<ArrowRight size={17} aria-hidden="true" /></Link>
  </section>;
}
