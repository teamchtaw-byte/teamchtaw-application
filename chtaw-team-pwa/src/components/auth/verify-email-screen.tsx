"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, BadgeCheck, LoaderCircle, Mail, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useCopy } from "@/lib/i18n";
import { destination } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { useCommunity } from "@/stores/community";
import { firebaseEnabled } from "@/services/firebase";
import { ApiError } from "@/services/api-client";
import { CODE_LENGTH, emailVerificationService } from "@/services/email-verification.service";
import styles from "./verify-email-screen.module.css";

const onlyDigits = (value: string) => value.replace(/\D/g, "").slice(0, CODE_LENGTH);

export function VerifyEmailScreen() {
  const { t, language } = useCopy();
  const setLanguage = usePreferences(state => state.setLanguage);
  const router = useRouter();
  const session = useCommunity(state => state.session);
  const account = useCommunity(state => state.users.find(item => item.id === state.session?.userId));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"verify" | "send" | "leave" | null>(null);
  const [notice, setNotice] = useState<{ text: string; success?: boolean } | null>(null);
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(0);
  const lock = useRef(false);
  const mounted = useRef(false);
  const autoSent = useRef(false);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const userId = session?.userId;
  const email = account?.email;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!deadline) return;
    const update = () => { const current = Date.now(); setNow(current); if (current >= deadline) setDeadline(0); };
    update();
    const interval = setInterval(update, 250);
    return () => clearInterval(interval);
  }, [deadline]);

  function waitFor(retryAfter: number) { setDeadline(Date.now() + Math.max(0, retryAfter) * 1000); setNow(Date.now()); }
  function failure(error: unknown) {
    if (error instanceof ApiError && error.status === 401) return "Votre session a expiré. Reconnectez-vous pour reprendre la vérification.";
    return error instanceof ApiError && error.message ? error.message : "Impossible de terminer la demande. Veuillez réessayer.";
  }

  async function send(automatic = false) {
    if (lock.current || !userId || (!automatic && Date.now() < deadline)) return;
    lock.current = true; setBusy("send"); setNotice(null);
    try {
      const result = await emailVerificationService.send();
      if (!mounted.current) return;
      waitFor(result.retryAfter);
      setNotice(result.sent
        ? { text: "Code envoyé. Pensez à vérifier vos indésirables.", success: true }
        : { text: "Un code vient d'être envoyé. Patientez avant d'en demander un nouveau.", success: true });
    } catch (error) {
      if (mounted.current) setNotice({ text: failure(error) });
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(null);
    }
  }
  // Un code part dès l'ouverture de l'écran (inscription ou reconnexion) ; le serveur évite tout doublon.
  useEffect(() => {
    if (!firebaseEnabled || !userId || autoSent.current || account?.emailVerified !== false) return;
    autoSent.current = true;
    void send(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, account?.emailVerified]);
  // Une adresse déjà vérifiée n'a rien à faire ici.
  useEffect(() => {
    if (account && account.emailVerified !== false) router.replace(destination(account));
  }, [account, router]);

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || !userId || code.length !== CODE_LENGTH) return;
    lock.current = true; setBusy("verify"); setNotice(null);
    try {
      await emailVerificationService.verify(code);
      await useCommunity.getState().restore();
      if (!mounted.current) return;
      const state = useCommunity.getState();
      const current = state.users.find(item => item.id === state.session?.userId);
      if (!current || current.id !== userId || current.emailVerified === false) throw Error("Account state unavailable.");
      router.replace(destination(current));
    } catch (error) {
      if (!mounted.current) return;
      setCode("");
      setNotice({ text: failure(error) });
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(null);
    }
  }
  async function returnToLogin() {
    if (lock.current) return;
    lock.current = true; setBusy("leave");
    try {
      // Un cookie d'application resté valide renverrait aussitôt l'utilisateur ici depuis /login.
      await useCommunity.getState().logout();
      if (mounted.current) router.replace("/login");
    } catch {
      if (mounted.current) setNotice({ text: "Impossible de terminer la demande. Veuillez réessayer." });
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  return <main className={styles.screen}>
    <header className={styles.header}>
      <div className={styles.languages} role="group" aria-label={t("Langue")}>
        <button type="button" lang="fr" aria-label="Français" aria-pressed={language === "fr"} onClick={() => setLanguage("fr")}>FR</button>
        <span aria-hidden="true">/</span>
        <button type="button" lang="en" aria-label="English" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
      </div>
      <BrandLogo className={styles.logo} />
    </header>
    <section className={styles.content} aria-labelledby="verify-email-title">
      <div className={styles.illustration} aria-hidden="true">
        <div className={styles.orbit} /><span className={styles.spark} />
        <div className={styles.envelope}><Mail size={68} strokeWidth={1.25} /><span className={styles.check}><BadgeCheck size={30} strokeWidth={1.8} /></span></div>
      </div>
      <h1 id="verify-email-title">{t("Vérifiez votre e-mail")}</h1>
      <p className={styles.description}>{t("Nous vous avons envoyé un code à 6 chiffres par e-mail. Saisissez-le ci-dessous.")}</p>
      <p className={styles.hint}>{t("Rien reçu ? Regardez dans les courriers indésirables (Spam) et, si le message y est, marquez-le « Non spam ».")}</p>
      {!firebaseEnabled ? <p className={styles.sessionStatus} role="status">{t("La vérification est momentanément indisponible.")}</p>
        : !userId ? <div className={styles.reconnect}>
          <p role="status">{t("Votre session a expiré. Reconnectez-vous pour reprendre la vérification.")}</p>
          <Button asChild className={styles.primary}><Link href="/login" aria-disabled={busy !== null} onClick={event => { event.preventDefault(); void returnToLogin(); }}>{t("Se reconnecter")}<ArrowRight size={18} aria-hidden="true" /></Link></Button>
        </div> : <>
          {email && <div className={styles.email}><Mail size={17} aria-hidden="true" /><span>{email}</span></div>}
          <form className={styles.codeForm} onSubmit={event => void verify(event)}>
            <label htmlFor="email-code">{t("Code de vérification")}</label>
            <input id="email-code" className={styles.code} name="code" value={code} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
              maxLength={CODE_LENGTH} placeholder="······" aria-describedby="email-code-hint" disabled={busy === "verify"}
              onChange={event => setCode(onlyDigits(event.target.value))} />
            <span id="email-code-hint" className={styles.hint}>{t("6 chiffres, valable 10 minutes.")}</span>
            <Button type="submit" className={styles.primary} disabled={busy !== null || code.length !== CODE_LENGTH}>
              {busy === "verify" ? <><LoaderCircle size={18} className={styles.spinner} aria-hidden="true" />{t("Vérification en cours…")}</> : <>{t("Vérifier mon adresse")}<ArrowRight size={18} aria-hidden="true" /></>}
            </Button>
          </form>
          <div className={styles.resend}><p>{t("Vous n'avez pas reçu le code ?")}</p>
            <button type="button" disabled={busy !== null || seconds > 0} onClick={() => void send()}>
              {busy === "send" ? t("Envoi en cours…") : seconds > 0 ? t("Nouvel envoi dans {seconds} s", { seconds }) : t("Renvoyer le code")}
            </button>
          </div>
        </>}
      <div className={styles.notice} role="status" aria-live="polite" aria-atomic="true">
        {notice && <p className={notice.success ? styles.success : undefined}>{notice.success && <BadgeCheck size={16} aria-hidden="true" />}{t(notice.text)}</p>}
      </div>
      <p className={styles.info}><ShieldCheck size={17} aria-hidden="true" /><span>{t("Après confirmation, votre compte sera soumis à la validation de l'administrateur.")}</span></p>
      <Link className={styles.back} href="/login" aria-disabled={busy !== null} onClick={event => { event.preventDefault(); void returnToLogin(); }}><ArrowLeft size={15} aria-hidden="true" />{t("Retour à la connexion")}</Link>
    </section>
  </main>;
}
