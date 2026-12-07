"use client";
import { useState } from "react";
import { Copy, Check } from "lucide-react";

/** Bouton « Copier » qui dit vrai : « Copié » seulement si le presse-papiers a accepté. */
export default function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState("done"); }
    catch { setState("failed"); }
    setTimeout(() => setState("idle"), 1800);
  };
  return (
    <button type="button" onClick={copy} disabled={!text} aria-label={`Copier : ${label}`}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0 disabled:opacity-30 ${state === "done" ? "bg-emerald-500 text-white" : state === "failed" ? "bg-red-500/70 text-white" : "bg-white/10 hover:bg-white/20 text-white/70 hover:text-white"}`}>
      {state === "done" ? <><Check size={11} /> Copié</> : state === "failed" ? "Échec, copie à la main" : <><Copy size={11} /> Copier</>}
    </button>
  );
}
