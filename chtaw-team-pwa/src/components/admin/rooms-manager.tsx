"use client";
import { useCallback, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { useCopy } from "@/lib/i18n";
import { attempt } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { roomsService, type Room } from "@/services/rooms.service";
import styles from "./rooms-manager.module.css";

export function RoomsManager() {
  const { text: copy } = useCopy();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const list = await roomsService.list(); if (Array.isArray(list)) setRooms(list); } catch { /* la liste reste vide */ }
  }, []);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    const done = await attempt(action, copy(success));
    await load();
    setBusy(false);
    return done;
  };
  return <section className={styles.card} aria-labelledby="rooms-title">
    <h2 id="rooms-title">{copy("Mes salles")}</h2>
    {!!rooms.length && <ul className={styles.list}>
      {rooms.map(room => <li key={room.id}>
        {room.name}
        <button type="button" disabled={busy} aria-label={copy("Retirer la salle {name}", { name: room.name })}
          onClick={() => void run(() => roomsService.remove(room.id), "Salle retirée.")}><X size={14} aria-hidden="true" /></button>
      </li>)}
    </ul>}
    <form className={styles.form} onSubmit={async event => {
      event.preventDefault();
      if (busy || !name.trim()) return;
      if (await run(() => roomsService.add(name.trim()), "Salle ajoutée.")) setName("");
    }}>
      <input value={name} maxLength={60} placeholder={copy("Nom de la salle")} aria-label={copy("Nom de la salle")} onChange={event => setName(event.target.value)} />
      <Button type="submit" variant="secondary" disabled={busy || !name.trim()}><Plus size={16} aria-hidden="true" />{copy("Ajouter")}</Button>
    </form>
  </section>;
}
