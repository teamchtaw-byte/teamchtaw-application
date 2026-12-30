"use client";
import { useEffect, useState } from "react";
import { BarChart3, CalendarCheck, CalendarX } from "lucide-react";
import { attendanceService, type PersonalAttendancePage } from "@/services/attendance.service";
import { useCopy } from "@/lib/i18n";
import styles from "./student-home.module.css";

// Trois chiffres tirés des présences de l'élève : présent, absent, assiduité.
export function MyProgress() {
  const { t } = useCopy();
  const [stats, setStats] = useState<PersonalAttendancePage["stats"] | null>(null);
  useEffect(() => {
    let active = true;
    attendanceService.mine({ limit: "1" })
      .then(page => { if (active && page?.stats) setStats(page.stats); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  if (!stats) return null;
  const marked = stats.present + stats.absent;
  return <section className={styles.progress} aria-labelledby="my-progress-heading">
    <h2 id="my-progress-heading">{t("Mon suivi")}</h2>
    <div data-tone="good"><CalendarCheck size={20} aria-hidden="true" /><strong>{stats.present}</strong><span>{t("Présences")}</span></div>
    <div data-tone="bad"><CalendarX size={20} aria-hidden="true" /><strong>{stats.absent}</strong><span>{t("Absences")}</span></div>
    <div data-tone="rate"><BarChart3 size={20} aria-hidden="true" /><strong>{marked ? `${Math.round((stats.present / marked) * 100)} %` : "—"}</strong><span>{t("Assiduité")}</span></div>
  </section>;
}
