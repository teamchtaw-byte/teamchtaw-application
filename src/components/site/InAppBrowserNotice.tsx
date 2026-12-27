import { useEffect, useState } from "react";
import { useSiteCopy } from "@/lib/site-language";

// Navigateurs intégrés aux applications (Instagram, Facebook, TikTok, WhatsApp, etc.).
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|Bytedance|Line\/|Snapchat|Twitter|LinkedInApp|MicroMessenger|; wv\)/i;

export function InAppBrowserNotice() {
  const { language } = useSiteCopy();
  const [ios, setIos] = useState(false);
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    if (!IN_APP.test(ua)) return;
    if (/Android/i.test(ua)) {
      // Android : ouvre directement Chrome via une « intent ».
      const { host, pathname, search, hash } = window.location;
      window.location.replace(
        `intent://${host}${pathname}${search}${hash}#Intent;scheme=https;package=com.android.chrome;end`,
      );
      setShow(true);
      return;
    }
    // iOS : aucune méthode fiable pour forcer Safari, on guide l'utilisateur.
    setIos(/iPhone|iPad|iPod/i.test(ua));
    setShow(true);
  }, []);

  if (!show) return null;
  const en = language === "en";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      /* copie indisponible */
    }
  };
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-[200] flex items-center justify-between gap-3 bg-primary px-4 py-3 text-sm text-primary-foreground"
    >
      <span>
        {ios
          ? en
            ? "For the best experience, tap ••• or the share icon, then “Open in Safari”."
            : "Pour une meilleure expérience, touchez ••• ou l’icône de partage, puis « Ouvrir dans Safari »."
          : en
            ? "Open this page in Chrome for the best experience."
            : "Ouvrez cette page dans Chrome pour une meilleure expérience."}
      </span>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 rounded-md border border-current px-3 py-1"
      >
        {copied ? (en ? "Copied" : "Copié") : en ? "Copy link" : "Copier le lien"}
      </button>
    </div>
  );
}
