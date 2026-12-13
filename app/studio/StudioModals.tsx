"use client";
// Fenêtres du Studio : dialogue IA, versions, newsletter, BookTok, cohérence, doublons.
import { Copy, Loader2, CheckCircle, Sparkles, Undo2 } from "lucide-react";
import RichText from "@/components/RichText";
import { Modal } from "./shared";
import { paragraphDiff } from "@/lib/paragraphEdits";
import type { Studio } from "./useStudio";

export default function StudioModals({ s }: { s: Studio }) {
  const { fixProgress, appliedFixes, undoFix, chapters, dialogueIdx, setDialogueIdx, dialogueParagraph, setDialogueParagraph, dialogueInstruction, setDialogueInstruction, dialogueLoading, versionIdx, setVersionIdx, versions, diffIdx, setDiffIdx, consistencyResult, setConsistencyResult, consistencyLoading, showConsistency, setShowConsistency, consistencyIssues, selectedFixes, setSelectedFixes, applyingFixes, fixReport, duplicatesResult, setDuplicatesResult, duplicatesLoading, showDuplicates, setShowDuplicates, booktokContent, setBooktokContent, booktokLoading, showBooktok, setShowBooktok, newsletterIdx, setNewsletterIdx, newsletterContent, setNewsletterContent, newsletterLoading, runDialogue, restoreVersion, applySelectedFixes } = s;
  return (
    <>
      {/* Dialogue IA modal */}
      {dialogueIdx !== null && (
        <Modal title={`Dialogue IA — ${chapters[dialogueIdx]?.title}`} onClose={() => setDialogueIdx(null)}>
          <div className="space-y-4">
            <div>
              <label className="text-white/60 text-sm mb-1.5 block">Paragraphe à modifier</label>
              <textarea value={dialogueParagraph} onChange={e => setDialogueParagraph(e.target.value)} rows={5}
                placeholder="Colle ici le paragraphe que tu veux réécrire..."
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none resize-none" />
            </div>
            <div>
              <label className="text-white/60 text-sm mb-1.5 block">Instruction</label>
              <input value={dialogueInstruction} onChange={e => setDialogueInstruction(e.target.value)}
                placeholder="Ex: Rends ce passage plus dramatique et plus court"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none" />
            </div>
            <div className="flex gap-2">
              <button onClick={runDialogue} disabled={dialogueLoading || !dialogueParagraph || !dialogueInstruction}
                className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 text-emerald-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                {dialogueLoading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Réécrire
              </button>
              <button onClick={() => setDialogueIdx(null)} className="px-4 py-2.5 bg-white/5 text-white/50 rounded-xl text-sm">Fermer</button>
            </div>
            {dialogueParagraph && dialogueInstruction && (
              <div className="p-3 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                <p className="text-white/60 text-xs mb-1">Résultat (remplace dans le chapitre au clic &quot;Appliquer&quot;)</p>
                <p className="text-white/80 text-sm font-serif leading-relaxed">{dialogueParagraph}</p>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Versions modal */}
      {versionIdx !== null && (
        <Modal title={`Historique — ${chapters[versionIdx]?.title}`} onClose={() => setVersionIdx(null)}>
          {versions.length === 0 ? (
            <p className="text-white/40 text-sm">Aucune version sauvegardée pour ce chapitre.</p>
          ) : (
            <div className="space-y-3">
              {versions.map((v, i) => (
                <div key={i} className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-white/60 text-xs">{new Date(v.savedAt).toLocaleString("fr-FR")} {v.label ? `— ${v.label}` : ""}</span>
                    <button onClick={() => restoreVersion(v)}
                      className="px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 rounded-lg text-xs transition-colors">
                      Restaurer
                    </button>
                  </div>
                  <p className="text-white/50 text-xs font-serif line-clamp-3">{v.content.substring(0, 300)}...</p>
                  <button onClick={() => setDiffIdx(diffIdx === i ? null : i)} aria-expanded={diffIdx === i}
                    className="mt-2 text-xs text-purple-300 hover:text-purple-200">
                    {diffIdx === i ? "Masquer les changements" : "Voir les changements avec le texte actuel"}
                  </button>
                  {diffIdx === i && (() => {
                    const changes = paragraphDiff(v.content, chapters[versionIdx]?.content || "");
                    return changes.length === 0
                      ? <p className="mt-2 text-white/40 text-xs">Identique au texte actuel.</p>
                      : (
                        <div className="mt-2 space-y-2" aria-label="Avant / après">
                          <p className="text-white/40 text-xs">{changes.length} paragraphe{changes.length > 1 ? "s" : ""} différent{changes.length > 1 ? "s" : ""} — en rouge cette version, en vert le texte actuel</p>
                          {changes.map((c, k) => (
                            <div key={k} className="grid gap-1 text-xs leading-relaxed">
                              {c.before !== null && <p className="px-2 py-1 rounded bg-red-500/10 text-red-200/80 line-through decoration-red-300/40">{c.before}</p>}
                              {c.after !== null && <p className="px-2 py-1 rounded bg-emerald-500/10 text-emerald-100/90">{c.after}</p>}
                            </div>
                          ))}
                        </div>
                      );
                  })()}
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {/* Newsletter modal */}
      {newsletterIdx !== null && (
        <Modal title={`Newsletter — ${chapters[newsletterIdx]?.title}`} onClose={() => { setNewsletterIdx(null); setNewsletterContent(""); }}>
          {newsletterLoading ? (
            <div className="flex flex-col items-center py-10 gap-3">
              <Loader2 size={24} className="text-blue-400 animate-spin" />
              <p className="text-white/40 text-sm">Génération en cours...</p>
            </div>
          ) : (
            <>
              <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{newsletterContent}</pre>
              {newsletterContent && (
                <button onClick={() => navigator.clipboard.writeText(newsletterContent)}
                  className="mt-4 flex items-center gap-2 px-4 py-2 bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 rounded-xl text-sm transition-colors">
                  <Copy size={13} /> Copier
                </button>
              )}
            </>
          )}
        </Modal>
      )}

      {/* BookTok modal */}
      {showBooktok && (
        <Modal title="Scripts BookTok / Reels" onClose={() => { setShowBooktok(false); setBooktokContent(""); }}>
          {booktokLoading ? (
            <div className="flex flex-col items-center py-10 gap-3">
              <Loader2 size={24} className="text-rose-400 animate-spin" />
              <p className="text-white/40 text-sm">Génération en cours...</p>
            </div>
          ) : (
            <>
              <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{booktokContent}</pre>
              {booktokContent && (
                <button onClick={() => navigator.clipboard.writeText(booktokContent)}
                  className="mt-4 flex items-center gap-2 px-4 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 rounded-xl text-sm transition-colors">
                  <Copy size={13} /> Copier
                </button>
              )}
            </>
          )}
        </Modal>
      )}

      {/* Consistency modal */}
      {showConsistency && (
        <Modal title="Analyse de cohérence" onClose={() => { setShowConsistency(false); setConsistencyResult(""); }}>
          {consistencyLoading ? (
            <div className="flex flex-col items-center py-10 gap-3">
              <Loader2 size={24} className="text-violet-400 animate-spin" />
              <p className="text-white/40 text-sm">Analyse en cours...</p>
            </div>
          ) : (
            <div className="space-y-3">
              {consistencyResult && <p className="text-white/70 text-sm whitespace-pre-wrap">{consistencyResult}</p>}
              {consistencyIssues.length > 0 && (
                <>
                  <p className="text-white/40 text-xs">Coche les correctifs à appliquer : chaque chapitre concerné est réécrit en ne changeant que ces points (l&apos;ancienne version reste dans l&apos;historique).</p>
                  <ul className="space-y-2 max-h-[50vh] overflow-y-auto">
                    {consistencyIssues.map(issue => (
                      <li key={issue.id} className="p-3 rounded-xl border border-white/10 bg-white/[0.02]">
                        <label className="flex gap-3 cursor-pointer">
                          <input type="checkbox" className="mt-1 accent-violet-500" disabled={applyingFixes}
                            checked={selectedFixes.includes(issue.id)}
                            onChange={() => setSelectedFixes(prev => prev.includes(issue.id) ? prev.filter(x => x !== issue.id) : [...prev, issue.id])} />
                          <span className="text-sm">
                            <span className="text-violet-300 text-xs">{issue.chapter ? `Chapitre ${issue.chapter} — ${chapters[issue.chapter - 1]?.title || ""}` : "Tout le livre : corrigé dans chaque chapitre concerné"}{issue.type ? ` · ${issue.type}` : ""}</span>
                            <span className="block text-white/80 mt-0.5">{issue.problem}</span>
                            <span className="block text-emerald-300/80 mt-0.5">→ {issue.fix}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  {/* Pendant l'écriture, la boucle réécrit chapitres et sauvegarde : la correction serait écrasée. */}
                  <button onClick={applySelectedFixes} disabled={applyingFixes || selectedFixes.length === 0 || s.step === "write"}
                    title={s.step === "write" ? "Disponible quand l'écriture est finie ou en pause" : undefined}
                    className="flex items-center gap-2 px-4 py-2 bg-violet-500 hover:bg-violet-600 disabled:opacity-40 text-white rounded-xl text-sm font-medium transition-colors">
                    {applyingFixes ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                    {applyingFixes ? `Correction en cours… ${fixProgress}` : `Appliquer la sélection (${selectedFixes.length})`}
                  </button>
                </>
              )}
              {fixReport && <p className={`text-xs ${fixReport.startsWith("✓") ? "text-emerald-400" : fixReport.includes("annulée") ? "text-white/60" : "text-red-300"}`}>{fixReport}</p>}
              {appliedFixes.length > 0 && (
                <section className="space-y-3 pt-2 border-t border-white/10" aria-label="Corrections appliquées">
                  <p className="text-white/60 text-xs font-medium">Corrections appliquées : avant / après</p>
                  {appliedFixes.map(f => (
                    <div key={f.chapter} className="rounded-xl border border-white/10 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-white text-xs font-medium">Chapitre {f.chapter} · {f.changes.length} paragraphe{f.changes.length > 1 ? "s" : ""}</p>
                        <button onClick={() => undoFix(f.chapter)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-white/5 hover:bg-white/10 border border-white/10 text-white/70">
                          <Undo2 size={11} /> Annuler
                        </button>
                      </div>
                      {f.changes.map((c, k) => (
                        <div key={k} className="grid gap-1 text-xs leading-relaxed">
                          {c.before !== null && <p className="px-2 py-1 rounded bg-red-500/10 text-red-200/80 line-through decoration-red-300/40">{c.before}</p>}
                          {c.after !== null && <p className="px-2 py-1 rounded bg-emerald-500/10 text-emerald-100/90">{c.after}</p>}
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}
        </Modal>
      )}

      {/* Duplicates modal */}
      {showDuplicates && (
        <Modal title="Détecteur de répétitions" onClose={() => { setShowDuplicates(false); setDuplicatesResult(""); }}>
          {duplicatesLoading ? (
            <div className="flex flex-col items-center py-10 gap-3">
              <Loader2 size={24} className="text-orange-400 animate-spin" />
              <p className="text-white/40 text-sm">Analyse en cours...</p>
            </div>
          ) : (
            <>
              <RichText text={duplicatesResult} />
              {duplicatesResult && (
                <button onClick={() => navigator.clipboard.writeText(duplicatesResult)}
                  className="mt-4 flex items-center gap-2 px-4 py-2 bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 rounded-xl text-sm transition-colors">
                  <Copy size={13} /> Copier
                </button>
              )}
            </>
          )}
        </Modal>
      )}

    </>
  );
}
