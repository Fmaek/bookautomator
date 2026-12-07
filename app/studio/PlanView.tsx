"use client";
// Plan éditable avant l'écriture (étape « plan »).
import { Zap, Plus, Trash2, ArrowUp, ArrowDown, Loader2 } from "lucide-react";
import type { Studio } from "./useStudio";
import BiblePanel from "./BiblePanel";

export default function PlanView({ s }: { s: Studio }) {
  const { title, chapters, setChapters, step, generating, oneByOne, setOneByOne, checkEach, setCheckEach, isPoem, writeChapters, moveChapter } = s;
  // Pendant la génération, « Écrire » enregistrerait un livre vide : on n'affiche que l'attente.
  if (step === "plan" && generating) return (
    <div className="flex items-center gap-3 p-6 text-white/60 text-sm" role="status">
      <Loader2 size={16} className="animate-spin text-purple-400" /> Génération du plan de « {title} »… (environ 30 secondes)
    </div>
  );
  return (
    <>
          {step === "plan" && (
            <div>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-white font-semibold text-lg">{isPoem ? "Plan du recueil" : "Plan"} — {title}</h2>
                  <p className="text-white/40 text-sm">{chapters.length} {isPoem ? "poèmes" : "chapitres"}</p>
                </div>
                <div className="flex gap-3">
                  <button onClick={() => { const t = prompt(`Titre du ${isPoem ? "poème" : "chapitre"}:`); if (t) setChapters(prev => [...prev, { title: t, content: "", status: "pending" }]); }}
                    className="flex items-center gap-1.5 px-3 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-white/60 text-sm">
                    <Plus size={14} /> Ajouter
                  </button>
                  <label className="flex items-center gap-2 text-white/60 text-xs cursor-pointer">
                    <input type="checkbox" checked={oneByOne} onChange={e => setOneByOne(e.target.checked)} className="accent-purple-500" />
                    {isPoem ? "Poème par poème" : "Chapitre par chapitre"} (je relis entre chaque)
                  </label>
                  <label className="flex items-center gap-2 text-white/60 text-xs cursor-pointer" title="Un appel IA léger après chaque chapitre : les incohérences sont signalées tout de suite">
                    <input type="checkbox" checked={checkEach} onChange={e => setCheckEach(e.target.checked)} className="accent-purple-500" />
                    Vérifier la cohérence à chaque chapitre
                  </label>
                  <button onClick={() => writeChapters(oneByOne ? 1 : Infinity)}
                    className="flex items-center gap-2 px-5 py-2 bg-purple-500 hover:bg-purple-600 text-white rounded-xl text-sm font-medium">
                    <Zap size={14} /> {oneByOne ? (isPoem ? "Écrire le premier poème" : "Écrire le premier chapitre") : isPoem ? "Écrire tous les poèmes" : "Écrire tout le livre"}
                  </button>
                </div>
              </div>
              <BiblePanel s={s} />
              <div className="space-y-2">
                {chapters.map((ch, i) => (
                  <div key={i}>
                  {ch.part && ch.part !== chapters[i - 1]?.part && (
                    <p className="text-purple-300/80 text-xs font-semibold uppercase tracking-wide mt-4 mb-1">{ch.part}</p>
                  )}
                  <div className="flex items-center gap-3 p-3 bg-white/[0.03] rounded-xl border border-white/[0.06]">
                    <div className="flex flex-col gap-0.5">
                      <button onClick={() => moveChapter(i, -1)} disabled={i === 0} aria-label={`Monter le chapitre ${i + 1}`} className="text-white/20 hover:text-white disabled:opacity-20 transition-colors"><ArrowUp size={10} /></button>
                      <button onClick={() => moveChapter(i, 1)} disabled={i === chapters.length - 1} aria-label={`Descendre le chapitre ${i + 1}`} className="text-white/20 hover:text-white disabled:opacity-20 transition-colors"><ArrowDown size={10} /></button>
                    </div>
                    <span className="text-white/30 text-sm w-5">{i + 1}.</span>
                    <div className="flex-1 min-w-0">
                      <span className="text-white text-sm">{ch.title}</span>
                      {!isPoem && (
                        <textarea value={ch.beat || ""} rows={2}
                          onChange={e => setChapters(prev => prev.map((c, j) => j === i ? { ...c, beat: e.target.value } : c))}
                          placeholder="Feuille de route : ce qui doit se passer ou être traité dans ce chapitre"
                          aria-label={`Feuille de route du chapitre ${i + 1}`}
                          className="mt-1.5 w-full bg-white/[0.03] border border-white/[0.06] rounded-lg px-2.5 py-1.5 text-white/60 text-xs placeholder-white/20 focus:outline-none focus:border-purple-500/40 resize-y" />
                      )}
                    </div>
                    <button onClick={() => setChapters(prev => prev.filter((_, j) => j !== i))} aria-label={`Supprimer le chapitre ${i + 1}`} className="text-white/20 hover:text-red-400 transition-colors"><Trash2 size={13} /></button>
                  </div>
                  </div>
                ))}
              </div>
            </div>
          )}

    </>
  );
}
