// Code d'un QR scanné avant d'être connecté : gardé le temps de se connecter.
const KEY = "chtaw-presence-code";
export const pendingScan = {
  save(code: string) { try { sessionStorage.setItem(KEY, code); } catch { /* stockage indisponible : il faudra scanner à nouveau */ } },
  read() { try { return sessionStorage.getItem(KEY); } catch { return null; } },
  clear() { try { sessionStorage.removeItem(KEY); } catch { /* rien à effacer */ } },
};
