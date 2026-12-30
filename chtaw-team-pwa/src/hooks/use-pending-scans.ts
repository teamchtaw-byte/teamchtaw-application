import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api-client";

type Scan = { id: string; userId: string; optionId: string; scannedAt: string };

// Les scans de QR en attente d'accord, actualisés toutes les 10 secondes (réservé à l'admin).
export function usePendingScans(enabled: boolean) {
  const [scans, setScans] = useState<Scan[]>([]);
  const load = useCallback(async () => {
    const data = await api.request<{ pending?: Scan[] }>("/admin/presence");
    setScans(data?.pending ?? []);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const update = () => void Promise.resolve().then(load).catch(() => {});
    const first = setTimeout(update, 0);
    const timer = setInterval(() => { if (document.visibilityState === "visible") update(); }, 10000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [enabled, load]);
  return {
    find: (userId: string, optionId: string) => scans.find(scan => scan.userId === userId && scan.optionId === optionId),
    approve: async (id: string) => {
      await api.request(`/admin/presence/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "APPROVED" }) });
      setScans(current => current.filter(scan => scan.id !== id));
    },
  };
}
