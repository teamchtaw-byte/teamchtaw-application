"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QrCamera } from "./qr-camera";
import { CircleCheck, Clock, CircleX } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { useCommunity } from "@/stores/community";
import { api } from "@/services/api-client";
import { pendingScan } from "@/lib/presence-scan";
import styles from "./presence.module.css";

type Result = { status: "PENDING" | "APPROVED" | "REJECTED"; session: string; group: string; startsAt: string };
const messages = {
  PENDING: "Scan enregistré. En attente de l’accord de l’admin.",
  APPROVED: "Votre présence est confirmée.",
  REJECTED: "L’admin a refusé ce scan. Parlez-lui.",
};

export function ScanScreen() {
  const signedIn = useCommunity(state => Boolean(state.session));
  const router = useRouter();
  const [code, setCode] = useState(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("c") ?? pendingScan.read() ?? "");
  const [result, setResult] = useState<Result | null>(null);
  const [failure, setFailure] = useState("");

  const send = useCallback(async (value: string) => {
    setFailure("");
    try {
      setResult(await api.request<Result>("/presence/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: value }) }));
      pendingScan.clear();
    } catch (error) {
      pendingScan.clear();
      setFailure(error instanceof Error ? error.message : "Scan impossible.");
    }
  }, []);
  useEffect(() => {
    if (!code) return;
    if (!signedIn) { pendingScan.save(code); return; }
    // Différé et annulable : un double rendu ne doit envoyer qu’un seul scan.
    const timer = setTimeout(() => void send(code), 0);
    return () => clearTimeout(timer);
  }, [code, signedIn, send]);

  // Seuls les liens de présence et de paiement de cette application sont suivis.
  const read = useCallback((text: string) => {
    try {
      const url = new URL(text);
      const value = url.searchParams.get("c");
      if (url.origin !== window.location.origin || !value) return;
      if (url.pathname === "/scan") setCode(value);
      else if (url.pathname === "/pay") router.push(`/pay?c=${encodeURIComponent(value)}`);
    } catch { /* ce n'est pas un lien : on continue à chercher */ }
  }, [router]);

  const Icon = failure ? CircleX : result?.status === "APPROVED" ? CircleCheck : Clock;
  return <main className={styles.scan}>
    <BrandLogo />
    <h1>{code ? "Présence" : "Scanner"}</h1>
    {code === "" ? <><p>Visez le QR de l’entrée (présence) ou celui de l’admin (paiement).</p>{signedIn ? <QrCamera onRead={read} /> : <Link className="btn btn-primary" href="/login">Se connecter</Link>}</>
      : !signedIn ? <><p>Connectez-vous pour enregistrer votre présence.</p><Link className="btn btn-primary" href="/login">Se connecter</Link></>
      : result || failure ? <div role="status" className={styles.result}>
          <Icon size={56} aria-hidden="true" />
          <strong>{failure || messages[result!.status]}</strong>
          {result && !failure && <p>{result.session}<br />{result.group} · {new Date(result.startsAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</p>}
        </div>
      : <p role="status">Enregistrement…</p>}
    {signedIn && <Link href="/app">Retour à l’accueil</Link>}
  </main>;
}
