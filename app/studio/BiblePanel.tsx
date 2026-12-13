"use client";
// Bible du livre : visible et modifiable au plan et pendant la relecture ; envoyée avec chaque chapitre.
import { BookMarked } from "lucide-react";
import type { Studio } from "./useStudio";

export default function BiblePanel({ s }: { s: Studio }) {
  const { novelBible, setNovelBible, step, isPoem } = s;
  if (isPoem) return null;
  const writing = step === "write";
  const words = novelBible.trim() ? novelBible.trim().split(/\s+/).length : 0;
  return (
    <details className="mb-4 rounded-xl border border-amber-400/20 bg-amber-400/[0.04]" open={step === "plan" && !!novelBible}>
      <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer text-sm text-amber-100/90 select-none">
        <BookMarked size={14} />
        Bible du livre
        <span className="text-white/40 text-xs">
          {words ? `${words} mots — envoyée avec chaque chapitre, enrichie après chacun` : "vide — écris ici personnages, lieux, règles, termes à respecter"}
        </span>
      </summary>
      <div className="px-4 pb-4">
        <textarea value={novelBible} onChange={e => setNovelBible(e.target.value)} readOnly={writing} rows={10}
          aria-label="Bible du livre"
          placeholder={"Personnages (nom, âge, rôle, trait, secret), lieux, règles du monde, termes définis, ton et adresse au lecteur (tu / vous)…"}
          className="w-full bg-black/20 border border-white/[0.08] rounded-lg px-3 py-2 text-white/80 text-xs leading-relaxed placeholder-white/20 focus:outline-none focus:border-amber-400/40 resize-y read-only:opacity-60" />
        <p className="mt-1.5 text-white/35 text-[11px]">
          {writing
            ? "En lecture seule pendant l'écriture : chaque chapitre terminé peut y ajouter ce qu'il a inventé."
            : "Tes modifications servent dès le prochain chapitre écrit, régénéré ou continué. « Sauvegarder » l'enregistre dans le livre."}
        </p>
      </div>
    </details>
  );
}
