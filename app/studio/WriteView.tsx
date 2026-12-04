"use client";
// Écriture et relecture des chapitres (étapes « write » et « done »).
import { BookOpen, Zap, Copy, ChevronRight, Loader2, CheckCircle, Save, Sparkles, FileDown, RefreshCw, Mic, History, MessageSquare, BarChart3, AlertTriangle, Repeat2, Newspaper } from "lucide-react";
import { readabilityScore, readabilityLabel } from "./shared";
import type { Studio } from "./useStudio";
import BiblePanel from "./BiblePanel";

export default function WriteView({ s }: { s: Studio }) {
  const { checking, chapterIssues, openChapterIssues, router, title, chapters, setChapters, step, editingChapter, setEditingChapter, currentBookId, saved, regenIdx, generatingDesc, wordTarget, continueIdx, setContinueIdx, continueInstruction, setContinueInstruction, continueLoading, setDialogueIdx, setDialogueParagraph, setDialogueInstruction, consistencyLoading, stopRef, stopNow, pausing, setPausing, writeError, duplicatesLoading, booktokLoading, newsletterIdx, newsletterLoading, isPoem, isKids, isColoring, fetchIllustration, writeChapters, saveCurrentBook, updateChapterContent, regenerateChapter, continueChapter, openVersions, checkConsistency, checkDuplicates, generateBooktok, generateNewsletter, generateDescription } = s;
  return (
    <>
          {(step === "write" || step === "done") && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-white font-semibold">{title}</h2>
                  <p className="text-white/40 text-sm">{chapters.filter(c => c.status === "done").length}/{chapters.length} {isPoem ? "poèmes" : "chapitres"}</p>
                </div>
                {step === "write" && (
                  <button onClick={() => { stopRef.current = true; setPausing(true); }} disabled={pausing}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 disabled:opacity-50">
                    {pausing ? <><Loader2 size={14} className="animate-spin" /> Pause après ce chapitre…</> : "Pause"}
                  </button>
                )}
                {step === "write" && (
                  <button onClick={stopNow} title="Coupe le chapitre en cours et garde ce qui est déjà écrit"
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-200">
                    Arrêter maintenant
                  </button>
                )}
                {step === "done" && (
                  <button onClick={saveCurrentBook}
                    className={`flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-medium transition-all ${saved ? "bg-emerald-500 text-white" : "bg-purple-500 hover:bg-purple-600 text-white"}`}>
                    {saved ? <><CheckCircle size={14} /> Sauvegardé !</> : <><Save size={14} /> Sauvegarder</>}
                  </button>
                )}
              </div>

              {step === "done" && chapters.some(c => c.status === "pending") && (
                <div className="mb-4 p-3 rounded-xl border border-purple-500/30 bg-purple-500/10 space-y-2">
                  {writeError && <p className="text-amber-200 text-xs">{writeError}</p>}
                  <p className="text-white/70 text-sm">{chapters.filter(c => c.status === "pending").length} {isPoem ? "poème(s)" : "chapitre(s)"} encore à écrire.</p>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => writeChapters(1)} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm bg-white/5 hover:bg-white/10 border border-white/10 text-white">
                      <ChevronRight size={14} /> {isPoem ? "Écrire le poème suivant" : "Écrire le chapitre suivant"}
                    </button>
                    <button onClick={() => writeChapters()} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm bg-purple-500 hover:bg-purple-600 text-white font-medium">
                      <Zap size={14} /> {isPoem ? "Écrire tous les poèmes restants" : "Écrire tous les chapitres restants"}
                    </button>
                  </div>
                </div>
              )}

              {/* Arrêt sur le dernier chapitre (texte gardé) : plus rien « à écrire », le message reste visible. */}
              {step === "done" && writeError && !chapters.some(c => c.status === "pending") && (
                <p className="mb-4 text-amber-200 text-xs">{writeError}</p>
              )}

              <BiblePanel s={s} />

              {/* Progress bar */}
              <div className="w-full bg-white/5 rounded-full h-2 mb-3">
                <div className="bg-gradient-to-r from-purple-500 to-pink-500 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${(chapters.filter(c => c.status === "done").length / Math.max(chapters.length, 1)) * 100}%` }} />
              </div>

              {/* Word count + readability bar */}
              {(() => {
                const allText = chapters.filter(c => c.status === "done").map(c => c.content).join(" ");
                const wc = allText.split(/\s+/).filter(Boolean).length;
                const rs = readabilityScore(allText);
                const rl = readabilityLabel(rs);
                const pct = wordTarget ? Math.min(100, Math.round((wc / wordTarget) * 100)) : null;
                return (
                  <div className="flex items-center gap-4 mb-5 text-xs">
                    <span className="text-white/40">{wc.toLocaleString()} mots</span>
                    {wordTarget > 0 && (
                      <div className="flex items-center gap-2 flex-1">
                        <div className="flex-1 bg-white/5 rounded-full h-1.5">
                          <div className={`h-1.5 rounded-full transition-all ${pct! >= 100 ? "bg-emerald-500" : "bg-amber-400"}`}
                            style={{ width: `${pct}%` }} />
                        </div>
                        <span className={`${pct! >= 100 ? "text-emerald-400" : "text-white/40"}`}>{pct}% / {wordTarget.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <BarChart3 size={10} className={rl.color} />
                      <span className={rl.color}>{rl.label}</span>
                      <span className="text-white/20">({rs}/100)</span>
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                {chapters.map((ch, i) => (
                  <div key={i} className={`rounded-xl border transition-all ${ch.status === "writing" ? "border-purple-500/50 bg-purple-500/10" : ch.status === "done" ? "border-white/10 bg-white/[0.02]" : "border-white/[0.06]"}`}>
                    <div className="flex items-center gap-3 p-4 cursor-pointer"
                      onClick={() => ch.status === "done" && setEditingChapter(editingChapter === i ? null : i)}>
                      {ch.status === "writing" && <Loader2 size={14} className="text-purple-400 animate-spin shrink-0" />}
                      {ch.status === "done" && <CheckCircle size={14} className="text-emerald-400 shrink-0" />}
                      {ch.status === "pending" && <div className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0" />}
                      <span className="text-white text-sm font-medium flex-1">{ch.title}</span>
                      {checking === i && <span className="text-white/40 text-xs flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> vérification…</span>}
                      {!!chapterIssues[i + 1]?.length && (
                        <button onClick={e => { e.stopPropagation(); openChapterIssues(i + 1); }}
                          className="flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs bg-amber-500/15 border border-amber-500/30 text-amber-200 hover:bg-amber-500/25"
                          title="Incohérences trouvées à l'écriture : voir et corriger">
                          <AlertTriangle size={11} /> {chapterIssues[i + 1].length} à revoir
                        </button>
                      )}
                      {/* Pendant l'écriture, la boucle réécrit la liste des chapitres : une modification ici serait perdue. */}
                      {ch.status === "done" && step !== "write" && (
                        <div className="flex items-center gap-1">
                          <button onClick={e => { e.stopPropagation(); const id = saveCurrentBook(); if (id) router.push(`/podcast?bookId=${id}&chapter=${i}`); }}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Podcast de ce chapitre (ouvre le Podcast Studio)">
                              <Mic size={11} className="text-white/30 hover:text-pink-400" />
                          </button>
                          <button onClick={e => { e.stopPropagation(); generateNewsletter(i); }}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Newsletter">
                            <Newspaper size={11} className={`text-white/30 hover:text-blue-400 ${newsletterLoading && newsletterIdx === i ? "animate-pulse text-blue-400" : ""}`} />
                          </button>
                          <button onClick={e => { e.stopPropagation(); setContinueIdx(continueIdx === i ? null : i); setContinueInstruction(""); }}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Continuer">
                            <ChevronRight size={11} className={`text-white/30 hover:text-cyan-400 ${continueIdx === i ? "text-cyan-400" : ""}`} />
                          </button>
                          <button onClick={e => { e.stopPropagation(); setDialogueIdx(i); setDialogueParagraph(""); setDialogueInstruction(""); }}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Dialogue IA">
                            <MessageSquare size={11} className="text-white/30 hover:text-emerald-400" />
                          </button>
                          <button onClick={e => { e.stopPropagation(); openVersions(i); }}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Historique">
                            <History size={11} className="text-white/30 hover:text-amber-400" />
                          </button>
                          <button onClick={e => { e.stopPropagation(); regenerateChapter(i); }} disabled={regenIdx !== null}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Regénérer">
                            <RefreshCw size={11} className={`text-white/30 hover:text-purple-400 ${regenIdx === i ? "animate-spin text-purple-400" : ""}`} />
                          </button>
                          <span className="text-white/30 text-xs">{editingChapter === i ? "▲" : "✏️"}</span>
                        </div>
                      )}
                    </div>
                    {ch.status === "writing" && (ch.draft
                      ? <div className="px-4 pb-3" aria-live="polite">
                          <p className="text-purple-300/60 text-xs mb-1.5">Rédaction en cours… {ch.draft.split(/\s+/).filter(Boolean).length} mots</p>
                          {/* Les derniers paragraphes seulement : le texte complet s'affiche à la fin du chapitre. */}
                          <p className="text-white/70 text-sm leading-relaxed whitespace-pre-wrap max-h-64 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_25%)]">{ch.draft.slice(-1500)}</p>
                        </div>
                      : <p className="text-purple-300/60 text-xs animate-pulse px-4 pb-3">Rédaction en cours...</p>)}
                    {/* Continue panel */}
                    {ch.status === "done" && continueIdx === i && (
                      <div className="px-4 pb-4 border-t border-cyan-500/20 pt-3">
                        <p className="text-cyan-300 text-xs font-medium mb-2">Continuer l&apos;écriture</p>
                        <input value={continueInstruction} onChange={e => setContinueInstruction(e.target.value)}
                          placeholder="Instruction (optionnel) — ex: Ajoute un exemple concret"
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs focus:outline-none mb-2" />
                        <div className="flex gap-2">
                          <button onClick={() => continueChapter(i)} disabled={continueLoading}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500/20 border border-cyan-500/30 hover:bg-cyan-500/30 text-cyan-300 rounded-lg text-xs transition-colors disabled:opacity-50">
                            {continueLoading ? <Loader2 size={10} className="animate-spin" /> : <ChevronRight size={10} />} Continuer
                          </button>
                          <button onClick={() => setContinueIdx(null)} className="px-3 py-1.5 bg-white/5 text-white/40 rounded-lg text-xs">Annuler</button>
                        </div>
                      </div>
                    )}
                    {ch.status === "done" && editingChapter === i && (
                      <div className="px-4 pb-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-3 text-xs text-white/30">
                            <span>{ch.content.split(/\s+/).filter(Boolean).length} mots</span>
                            {(() => { const rs = readabilityScore(ch.content); const rl = readabilityLabel(rs); return <span className={rl.color}>{rl.label}</span>; })()}
                          </div>
                        </div>
                        <textarea value={ch.content} onChange={e => updateChapterContent(i, e.target.value)} rows={14} readOnly={step === "write"}
                          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white/90 text-sm focus:outline-none focus:border-purple-500/50 resize-none leading-relaxed font-serif" />
                        <div className="flex justify-end gap-2 mt-2">
                          <button onClick={() => setEditingChapter(null)} className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/60 rounded-lg text-xs transition-colors">Fermer</button>
                          <button onClick={saveCurrentBook} className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-500 hover:bg-purple-600 text-white rounded-lg text-xs transition-colors"><Save size={11} /> Sauvegarder</button>
                        </div>
                      </div>
                    )}
                    {ch.status === "done" && editingChapter !== i && continueIdx !== i && ch.content && (
                      <p className="text-white/40 text-xs px-4 pb-3 line-clamp-2 font-serif">{ch.content.substring(0, 200)}...</p>
                    )}
                    {/* Illustration IA */}
                    {ch.generatingImage && (
                      <div className="px-4 pb-3 flex items-center gap-2 text-xs text-purple-300/60">
                        <Loader2 size={11} className="animate-spin" /> Génération de l&apos;illustration...
                      </div>
                    )}
                    {ch.imageUrl && !ch.generatingImage && (
                      <div className="px-4 pb-4">
                        <div className={`relative rounded-xl overflow-hidden border ${isColoring ? "border-pink-500/20" : isKids ? "border-blue-500/20" : "border-amber-500/20"}`}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={ch.imageUrl} alt={ch.title} className="w-full object-cover max-h-72" />
                          <div className="absolute top-2 right-2 flex gap-1.5">
                            <a href={ch.imageUrl} download={`${ch.title.replace(/[^a-z0-9]/gi,"_")}.jpg`}
                              className="p-1.5 bg-black/60 hover:bg-black/80 text-white/70 rounded-lg transition-colors text-xs">
                              ⬇
                            </a>
                            <button onClick={() => {
                              const idx = chapters.indexOf(ch);
                              setChapters(prev => { const n = [...prev]; n[idx] = {...n[idx], generatingImage: true, imageUrl: undefined}; return n; });
                              fetchIllustration(ch.title, Math.floor(Math.random() * 99999), currentBookId, idx).then(url => {
                                setChapters(prev => { const n = [...prev]; n[idx] = {...n[idx], imageUrl: url || undefined, generatingImage: false}; return n; });
                              });
                            }} className="p-1.5 bg-black/60 hover:bg-black/80 text-white/70 rounded-lg transition-colors text-xs" title="Regénérer l'image">
                              ↺
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {step === "done" && currentBookId && (
                <div className="mt-5 p-4 bg-gradient-to-r from-purple-500/10 to-pink-500/10 border border-purple-500/20 rounded-2xl">
                  <div className="flex items-center gap-2 mb-3">
                    <CheckCircle size={16} className="text-emerald-400" />
                    <span className="text-white font-semibold text-sm">Livre créé et sauvegardé dans ta bibliothèque !</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => router.push(`/read/${currentBookId}`)}
                      className="flex items-center gap-2 px-4 py-2 bg-purple-500 hover:bg-purple-600 text-white rounded-xl text-sm font-medium transition-colors">
                      <BookOpen size={14} /> Lire le livre
                    </button>
                    <button onClick={() => router.push(`/cover?title=${encodeURIComponent(title)}`)}
                      className="flex items-center gap-2 px-4 py-2 bg-pink-500/20 border border-pink-500/30 hover:bg-pink-500/30 text-pink-300 rounded-xl text-sm font-medium transition-colors">
                      🎨 Créer la couverture
                    </button>
                    <button onClick={generateDescription} disabled={generatingDesc}
                      className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                      {generatingDesc ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Description
                    </button>
                    <button onClick={() => router.push("/publish")}
                      className="flex items-center gap-2 px-4 py-2 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl text-sm transition-colors">
                      📤 Publier
                    </button>
                    <button onClick={generateBooktok} disabled={booktokLoading}
                      className="flex items-center gap-2 px-4 py-2 bg-rose-500/20 border border-rose-500/30 hover:bg-rose-500/30 text-rose-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                      {booktokLoading ? <Loader2 size={13} className="animate-spin" /> : "🎥"} BookTok
                    </button>
                  </div>
                </div>
              )}

              {step === "done" && (
                <div className="flex flex-wrap gap-3 mt-3 pt-3 border-t border-white/5">
                  <a href={currentBookId ? `/book/${currentBookId}` : undefined} target="_blank" rel="noopener"
                    onClick={() => saveCurrentBook()}
                    className="flex items-center gap-2 px-4 py-2 bg-red-500/20 border border-red-500/30 hover:bg-red-500/30 text-red-300 rounded-xl text-sm font-medium transition-colors">
                    <FileDown size={14} /> Version livre (PDF)
                  </a>
                  <button onClick={generateDescription} disabled={generatingDesc}
                    className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 border border-amber-500/30 hover:bg-amber-500/30 text-amber-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                    {generatingDesc ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    Générer description
                  </button>
                  <button onClick={() => {
                    const full = chapters.map(c => `## ${c.title}\n\n${c.content}`).join("\n\n");
                    navigator.clipboard.writeText(`# ${title}\n\n${full}`);
                  }} className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
                    <Copy size={14} /> Copier tout
                  </button>
                  <button onClick={() => checkConsistency()} disabled={consistencyLoading}
                    className="flex items-center gap-2 px-4 py-2 bg-violet-500/20 border border-violet-500/30 hover:bg-violet-500/30 text-violet-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                    {consistencyLoading ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />} Cohérence
                  </button>
                  <button onClick={() => checkDuplicates()} disabled={duplicatesLoading}
                    className="flex items-center gap-2 px-4 py-2 bg-orange-500/20 border border-orange-500/30 hover:bg-orange-500/30 text-orange-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                    {duplicatesLoading ? <Loader2 size={14} className="animate-spin" /> : <Repeat2 size={14} />} Doublons
                  </button>
                  <button onClick={() => router.push("/library")} className="flex items-center gap-2 px-4 py-2 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl text-sm ml-auto transition-colors hover:bg-emerald-500/30">
                    <BookOpen size={14} /> Voir dans ma bibliothèque
                  </button>
                </div>
              )}
            </div>
          )}
    </>
  );
}
