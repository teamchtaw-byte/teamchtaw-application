import { toast } from "sonner";
import type { AppNotification } from "@/services/notifications.service";
import { useNotifications } from "@/stores/notifications";

// Deux notes brèves ; le navigateur les refuse tant que la page n'a pas été touchée, sans gravité.
function chime() {
  try {
    const audio = new AudioContext();
    [880, 1320].forEach((frequency, index) => {
      const note = audio.createOscillator(), volume = audio.createGain(), at = audio.currentTime + index * 0.12;
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0.12, at);
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
      note.connect(volume).connect(audio.destination);
      note.start(at);
      note.stop(at + 0.2);
    });
    setTimeout(() => void audio.close(), 800);
    navigator.vibrate?.(150);
  } catch { /* pas de son disponible */ }
}

// Alerte à l'arrivée d'une notification pendant que l'application est ouverte.
export function alertOnArrival() {
  let seen: Set<string> | null = null, newest = 0;
  return useNotifications.subscribe((state, previous) => {
    // La première liste reçue sert de point de départ : rien n'est annoncé.
    if (!seen) {
      if (previous.loading && !state.loading && !state.error && state.owner) {
        seen = new Set(state.items.map(item => item.id));
        newest = Math.max(0, ...state.items.map(item => Date.parse(item.createdAt)));
      }
      return;
    }
    if (state.items === previous.items) return;
    const fresh: AppNotification[] = state.items.filter(item => !item.readAt && !seen!.has(item.id) && Date.parse(item.createdAt) > newest);
    state.items.forEach(item => seen!.add(item.id));
    newest = Math.max(newest, ...state.items.map(item => Date.parse(item.createdAt)));
    // La conversation déjà à l'écran n'a pas besoin d'alerte.
    const unseen = fresh.filter(item => !window.location.pathname.endsWith(`/groups/${item.groupId}`));
    if (!unseen.length) return;
    const first = unseen[0]!;
    toast(first.title, { description: unseen.length > 1 ? `${first.body} (+${unseen.length - 1})` : first.body, duration: 6000 });
    chime();
  });
}
