"use client";
import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { currentLanguage, useCopy } from "@/lib/i18n";
import { localDateTime } from "@/features/session-polls";
import styles from "./date-time-field.module.css";

const two = (n: number) => String(n).padStart(2, "0");

// Calendrier aux couleurs de l'application. La valeur reste « AAAA-MM-JJTHH:mm » (heure de Tunis) :
// le champ natif, invisible, la porte et garde le contrôle « champ obligatoire » du formulaire.
export function DateTimeField({ label, value, disabled, onChange }: { label: string; value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const { text: copy } = useCopy();
  const locale = currentLanguage() === "en" ? "en-GB" : "fr-FR";
  const [open, setOpen] = useState(false);
  const [today] = useState(() => localDateTime(new Date().toISOString()).slice(0, 10));
  const [day, time = ""] = value.split("T");
  const [hour = "17", minute = "00"] = time ? time.split(":") : [];
  const [month, setMonth] = useState(() => (day || today).slice(0, 7));
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const blanks = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const length = new Date(year, monthNumber, 0).getDate();
  const shift = (step: number) => { const next = new Date(year, monthNumber - 1 + step, 1); setMonth(`${next.getFullYear()}-${two(next.getMonth() + 1)}`); };
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, i) => two(i * 5)), minute])].sort();
  const shown = day ? `${new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · ${hour}:${minute}` : copy("Choisir la date et l’heure");

  return <div className={styles.field}>
    <span className={styles.label}>{label}</span>
    <button type="button" className={styles.trigger} disabled={disabled} aria-expanded={open} data-empty={!day}
      onClick={() => { if (!open) setMonth((day || today).slice(0, 7)); setOpen(!open); }}>
      <CalendarDays size={18} aria-hidden="true" />{shown}
    </button>
    <input className={styles.native} type="datetime-local" required tabIndex={-1} aria-label={label} disabled={disabled} value={value} onChange={event => onChange(event.target.value)} />
    {open && !disabled && <div className={styles.panel}>
      <div className={styles.head}>
        <button type="button" aria-label={copy("Mois précédent")} disabled={month <= today.slice(0, 7)} onClick={() => shift(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>
        <strong>{new Date(year, monthNumber - 1, 1).toLocaleDateString(locale, { month: "long", year: "numeric" })}</strong>
        <button type="button" aria-label={copy("Mois suivant")} onClick={() => shift(1)}><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
      <div className={styles.grid}>
        {Array.from({ length: 7 }, (_, i) => <span key={i} className={styles.weekday}>{new Date(2026, 0, 5 + i).toLocaleDateString(locale, { weekday: "short" }).replace(".", "")}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`blank-${i}`} />)}
        {Array.from({ length }, (_, i) => {
          const date = `${month}-${two(i + 1)}`;
          return <button key={date} type="button" className={styles.day} disabled={date < today} aria-pressed={date === day} data-today={date === today}
            aria-label={new Date(`${date}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" })}
            onClick={() => onChange(`${date}T${hour}:${minute}`)}>{i + 1}</button>;
        })}
      </div>
      <div className={styles.time}>
        <Clock size={18} aria-hidden="true" />
        <select aria-label={copy("Heure")} value={hour} disabled={!day} onChange={event => onChange(`${day}T${event.target.value}:${minute}`)}>
          {Array.from({ length: 24 }, (_, i) => two(i)).map(h => <option key={h}>{h}</option>)}
        </select>
        <b aria-hidden="true">:</b>
        <select aria-label={copy("Minutes")} value={minute} disabled={!day} onChange={event => onChange(`${day}T${hour}:${event.target.value}`)}>
          {minutes.map(m => <option key={m}>{m}</option>)}
        </select>
        <button type="button" className={styles.done} disabled={!day} onClick={() => setOpen(false)}>OK</button>
      </div>
    </div>}
  </div>;
}
