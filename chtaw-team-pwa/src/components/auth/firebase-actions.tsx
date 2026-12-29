"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { applyActionCode, confirmPasswordReset, sendPasswordResetEmail, verifyPasswordResetCode } from "firebase/auth";
import { firebaseAuth, firebaseEnabled, emailActionSettings } from "@/services/firebase";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useCommunity } from "@/stores/community";

export function FirebaseActions({ screen }: { screen: "forgot" | "action" }) {
  const params = useSearchParams();
  const store = useCommunity();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [nextSend, setNextSend] = useState(0);
  const mode = params.get("mode");
  const code = params.get("oobCode");
  const reset = screen === "action" && mode === "resetPassword";
  const invalid = screen === "action" && (!code || !["verifyEmail", "resetPassword"].includes(mode ?? ""));
  const title = done ? (reset ? "Mot de passe modifié." : screen === "forgot" ? "Consultez votre messagerie." : "Adresse e-mail confirmée.")
    : screen === "forgot" ? "Mot de passe oublié ?"
    : reset ? "Choisissez un nouveau mot de passe." : "Confirmez votre adresse e-mail.";
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMessage("");
    try { await action(); }
    catch { setMessage("Opération impossible. Le lien peut être invalide ou expiré. Demandez un nouveau lien ou réessayez plus tard."); }
    finally { setBusy(false); setPassword(""); setConfirm(""); }
  }
  return <main className="auth-main" style={{ minHeight: "100dvh" }}>
    <Link href="/login" aria-label="Team Chtaw"><BrandLogo /></Link>
    <div className="auth-form">
      <h1>{title}</h1>
      {!firebaseEnabled ? <p>Ce service n’est pas encore activé.</p> : <>
        {done && screen !== "forgot" && <p>{reset ? "Reconnectez-vous avec votre nouveau mot de passe. L’approbation du compte reste inchangée." : "Votre adresse est vérifiée. L’accès à l’application reste soumis à l’approbation de l’administrateur."}</p>}
        {invalid && <p role="alert">Lien invalide ou incomplet. Demandez un nouveau lien.</p>}
        {!done && !invalid && <form className="form-stack" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            if (screen === "forgot") {
              if (Date.now() < nextSend) { setMessage("Patientez une minute avant une nouvelle demande."); return; }
              setNextSend(Date.now() + 60000);
              // Firebase enumeration protection must also be enabled in the project.
              try { await sendPasswordResetEmail(firebaseAuth(), email.trim().toLowerCase(), emailActionSettings()); } catch { /* Same public response for unknown addresses, quota and delivery errors. */ }
              setMessage("Si un compte correspond à cette adresse, vous recevrez un lien de réinitialisation. En cas d’absence, vérifiez les indésirables et réessayez plus tard.");
              setDone(true);
            } else if (reset) {
              if (password.length < 12 || password !== confirm) { setMessage("Utilisez au moins 12 caractères et deux mots de passe identiques."); return; }
              await verifyPasswordResetCode(firebaseAuth(), code!);
              await confirmPasswordReset(firebaseAuth(), code!, password);
              await store.logout().catch(() => undefined);
              setDone(true);
            } else {
              await applyActionCode(firebaseAuth(), code!);
              setDone(true);
            }
          });
        }}>
          {screen === "forgot" && <label>Adresse e-mail<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
          {reset && <label>Nouveau mot de passe<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
          {reset && <label>Confirmer le mot de passe<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>}
          <Button disabled={busy} type="submit">{busy ? "Traitement en cours…" : screen === "forgot" ? "Demander un lien" : reset ? "Enregistrer le mot de passe" : "Confirmer mon adresse"}</Button>
        </form>}
      </>}
      {message && <p role="status">{message}</p>}
      <p><Link href="/login">Se connecter</Link> · <Link href="/forgot-password">Demander un nouveau lien de réinitialisation</Link></p>
    </div>
  </main>;
}
