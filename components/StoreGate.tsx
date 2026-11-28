"use client";
// Charge la bibliothèque depuis le serveur avant d'afficher les pages (elles lisent les livres sans attendre),
// et signale un enregistrement qui n'est pas encore passé.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { hydrateStore, storeStatus, STORE_STATUS_EVENT } from "@/lib/serverStore";

export default function StoreGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<{ unsaved: number; error: string | null }>({ unsaved: 0, error: null });

  // Non connecté (page de connexion) : rien à charger, la page s'affiche telle quelle.
  const hydrate = () => hydrateStore().then(() => setState("ready"))
    .catch(e => { setError(e instanceof Error ? e.message : "Serveur injoignable"); setState("error"); });
  const retry = () => { setState("loading"); void hydrate(); };

  useEffect(() => {
    void hydrate();
    const onStatus = () => setStatus(storeStatus());
    window.addEventListener(STORE_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(STORE_STATUS_EVENT, onStatus);
  }, []);

  if (state === "loading") return (
    <div className="h-full flex items-center justify-center text-white/40 text-sm gap-2" role="status">
      <Loader2 size={16} className="animate-spin" /> Chargement de ta bibliothèque…
    </div>
  );
  if (state === "error") return (
    <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
      <p className="text-red-300 text-sm">Bibliothèque impossible à charger : {error}</p>
      <p className="text-white/40 text-xs">Tes livres ne sont pas perdus : ils sont sur ce PC (dossier data/store) ou encore dans le navigateur.</p>
      <button onClick={retry} className="px-4 py-2 rounded-xl bg-purple-500 hover:bg-purple-600 text-white text-sm">Réessayer</button>
    </div>
  );
  return (
    <>
      {status.error && (
        <p className="sticky top-0 z-30 px-4 py-2 text-xs bg-amber-500/15 border-b border-amber-500/30 text-amber-200" role="alert">
          {status.error} {status.unsaved > 0 ? `(${status.unsaved} en attente — ne ferme pas l'onglet)` : ""}
        </p>
      )}
      {children}
    </>
  );
}
