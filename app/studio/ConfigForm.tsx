"use client";
// Formulaire de configuration du livre (étape « config »).
import React from "react";
import { Play, ChevronRight, Loader2, Globe, Target, Fingerprint } from "lucide-react";
import { CATEGORIES } from "@/lib/categories";
import { FICTION_STRUCTURES, NONFICTION_STRUCTURES } from "@/lib/structures";
import { subStylesFor } from "@/lib/studioOptions";
import { formatFor, NOVEL_GENRE_FAMILIES } from "@/lib/genres";
import { LANGUAGES } from "./shared";
import type { Studio } from "./useStudio";

export default function ConfigForm({ s }: { s: Studio }) {
  const { title, setTitle, authorName, setAuthorName, category, setCategory, description, setDescription, generating, step, setWritingStyle, language, setLanguage, wordTarget, setWordTarget, savedStyles, selectedStyleId, setSelectedStyleId, categoryFocus, setCategoryFocus, categorySubStyles, setCategorySubStyles, styleBrief, setStyleBrief, scenario, setScenario, showAdvanced, setShowAdvanced, themes, setThemes, structureId, setStructureId, chapterCount, setChapterCount, partCount, setPartCount, twistCount, setTwistCount, withImages, setWithImages, imageStyle, setImageStyle, isPoem, isKids, isRiddle, isColoring, isNovel, isIllustrated, novelCharacters, novelTwists, novelUniverse, setNovelUniverse, novelGenre, setNovelGenre, addNovelChar, removeNovelChar, updateNovelChar, addNovelTwist, removeNovelTwist, updateNovelTwist, generatePlan, inputClass, selectClass } = s;
  return (
    <>
          {step === "config" && (
            <div className="space-y-4">
              <h2 className="text-white font-semibold text-lg">Configuration du livre</h2>
              <div>
                <label className="text-white/60 text-sm mb-2 block">Titre / Idée du livre *</label>
                <input value={title} onChange={e => setTitle(e.target.value)}
                  placeholder="Ex: Gagner 1000€/mois en ligne depuis l'Afrique" className={inputClass} />
              </div>
              {showAdvanced && (<>
              <div>
                <label htmlFor="author-name" className="text-white/60 text-sm mb-2 block">Nom d&apos;auteur (page de titre et copyright)</label>
                <input id="author-name" value={authorName} onChange={e => setAuthorName(e.target.value)}
                  placeholder="Ex: Awa Ndiaye" className={inputClass} />
              </div>
              </>)}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                <div>
                  <label className="text-white/60 text-sm mb-2 block">Catégorie</label>
                  <select value={category} onChange={e => {
                    const v = e.target.value;
                    setCategory(v);
                    setCategorySubStyles([]);
                    setStyleBrief("");
                    setStructureId("auto");
                    setPartCount("");
                    setTwistCount("");
                    // Auto-enable images for illustrated books
                    const autoImg = v.includes("coloriage") || (v.includes("enfant") && !v.includes("coloriage"));
                    setWithImages(autoImg);
                    setImageStyle(v.includes("coloriage") ? "traits-epais" : v.includes("enfant") ? "aquarelle" : "enigme-simple");
                  }} className={selectClass}>
                    <option value="">Choisir...</option>
                    {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              {(isPoem || showAdvanced || selectedStyleId) && (<>
              <div>
                <label className="text-white/60 text-sm mb-2 block">
                  {isPoem ? "Genre(s) poétique(s)" : isNovel ? "Style(s) narratif(s)" : "Style(s) d'écriture"}
                  {categorySubStyles.length > 0 && <span className="ml-2 text-purple-400 text-xs">({categorySubStyles.length} sélectionné{categorySubStyles.length > 1 ? "s" : ""} — fusion créative)</span>}
                </label>
                <div className="flex flex-wrap gap-2">
                  {(isPoem ? subStylesFor(category).slice(0, showAdvanced ? undefined : 8) : subStylesFor(category)
                  ).map(s => {
                    const isActive = categorySubStyles.includes(s);
                    return (
                      <button key={s} onClick={() => {
                        setCategorySubStyles(prev =>
                          prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]
                        );
                        if (!isPoem && !isNovel) setWritingStyle(s);
                        setSelectedStyleId("");
                      }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${isActive ? "bg-purple-500 text-white border-purple-400" : "bg-white/5 text-white/50 hover:text-white border-transparent"}`}>
                        {isActive && <span className="mr-1">✓</span>}{s}
                      </button>
                    );
                  })}
                </div>
                {categorySubStyles.length > 1 && (
                  <p className="text-purple-400/60 text-xs mt-2">✨ L&apos;IA va fusionner ces styles en une voix unique et cohérente</p>
                )}
                {showAdvanced && <div className="mt-3">
                  <label className="text-white/50 text-xs mb-1.5 block">Brief d&apos;écriture (optionnel) — décris ton style en tes propres mots</label>
                  <textarea
                    value={styleBrief}
                    onChange={e => setStyleBrief(e.target.value)}
                    rows={2}
                    placeholder="Ex: Écris comme Alain Mabanckou, style oral avec humour, phrases courtes, beaucoup de dialogues. Ou: Prose dense et lyrique à la Marguerite Yourcenar, peu de dialogues, longues phrases contemplatives..."
                    className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none placeholder-white/20 resize-none"
                  />
                </div>}
                {(showAdvanced || selectedStyleId) && savedStyles.length > 0 && (
                  <div className="mt-3">
                    <label className="text-white/40 text-xs mb-1.5 flex items-center gap-1.5 block">
                      <Fingerprint size={11} className="text-pink-400" /> Mon style cloné (Tone Cloner)
                    </label>
                    <select value={selectedStyleId} onChange={e => setSelectedStyleId(e.target.value)}
                      className="w-full bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none">
                      <option value="">— Sans style personnel —</option>
                      {savedStyles.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    {selectedStyleId && (
                      <p className="text-pink-400/70 text-xs mt-1.5 flex items-center gap-1">
                        <Fingerprint size={10} /> Style cloné appliqué à tous les chapitres
                      </p>
                    )}
                  </div>
                )}
              </div>
              </>)}


              {showAdvanced && (<>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                <div>
                  <label className="text-white/60 text-sm mb-2 flex items-center gap-1"><Globe size={13} /> Langue</label>
                  <select value={language} onChange={e => setLanguage(e.target.value)}
                    className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none">
                    {LANGUAGES.map(l => <option key={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-white/60 text-sm mb-2 flex items-center gap-1"><Target size={13} /> Objectif mots (optionnel)</label>
                  <input type="number" value={wordTarget || ""} onChange={e => setWordTarget(parseInt(e.target.value) || 0)}
                    placeholder="Ex: 20000" className={inputClass} />
                </div>
              </div>
              </>)}


              {isPoem && <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl"><p className="text-purple-300 text-sm">🎭 Mode Poésie — Recueil de poèmes avec images fortes et rythme.</p></div>}
              {/* ── LIVRES ILLUSTRÉS — configuration ── */}
              {isIllustrated && (
                <div className={`p-4 border rounded-2xl space-y-3 ${isColoring ? "bg-pink-500/5 border-pink-500/20" : isKids ? "bg-blue-500/5 border-blue-500/20" : "bg-amber-500/5 border-amber-500/20"}`}>
                  <p className={`text-xs font-semibold uppercase tracking-wider ${isColoring ? "text-pink-400" : isKids ? "text-blue-400" : "text-amber-400"}`}>
                    {isColoring ? "🖍️ Livre de coloriage" : isKids ? "👶 Livre illustré enfant" : "🧩 Livre d'énigmes"}
                    {isColoring && " — Scènes à colorier avec illustrations générées"}
                    {isKids && " — Langage simple, histoires colorées (3-8 ans)"}
                    {isRiddle && " — Devinettes, puzzles et charades avec réponses"}
                  </p>

                  {/* Toggle illustrations — obligatoire pour coloriage, optionnel pour les autres */}
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-white/70 text-sm font-medium">Illustrations IA par page</p>
                      <p className="text-white/30 text-xs mt-0.5">
                        {isColoring ? "Activé — chaque scène reçoit une illustration en contours" : isKids ? "Recommandé — une image générée par chapitre" : "Optionnel — certaines énigmes se passent d'image"}
                      </p>
                    </div>
                    <button
                      onClick={() => { if (!isColoring) setWithImages(p => !p); }}
                      className={`relative w-12 h-6 rounded-full transition-colors ${withImages || isColoring ? (isColoring ? "bg-pink-500" : isKids ? "bg-blue-500" : "bg-amber-500") : "bg-white/10"} ${isColoring ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}
                    >
                      <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${withImages || isColoring ? "translate-x-6" : "translate-x-0.5"}`} />
                    </button>
                  </div>

                  {/* Style de l'illustration */}
                  {(withImages || isColoring) && (
                    <div>
                      <p className="text-white/40 text-xs mb-2">Style d&apos;illustration</p>
                      <div className="flex flex-wrap gap-2">
                        {(isColoring
                          ? [
                              { key: "traits-epais",   label: "Traits épais classique" },
                              { key: "manga-simple",   label: "Style manga/BD" },
                              { key: "album-jeunesse", label: "Album jeunesse" },
                            ]
                          : isKids
                          ? [
                              { key: "aquarelle",    label: "Aquarelle douce" },
                              { key: "cartoon-colore", label: "Cartoon coloré" },
                              { key: "style-pixar",  label: "Style Pixar" },
                              { key: "classique",    label: "Illustration classique" },
                            ]
                          : [
                              { key: "enigme-simple",  label: "Simple & fun" },
                              { key: "enigme-mystere", label: "Mystérieux & ludique" },
                            ]
                        ).map(s => (
                          <button key={s.key} onClick={() => setImageStyle(s.key)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${imageStyle === s.key ? `${isColoring ? "bg-pink-500 border-pink-400" : isKids ? "bg-blue-500 border-blue-400" : "bg-amber-500 border-amber-400"} text-white` : "bg-white/5 text-white/50 hover:text-white border-transparent"}`}>
                            {s.label}
                          </button>
                        ))}
                      </div>
                      <p className="text-white/20 text-xs mt-1.5">⏱️ Génération ~10 sec par illustration (FLUX, sans filigrane)</p>
                    </div>
                  )}
                </div>
              )}

              {/* ── Focus spécifique par catégorie ── */}
              {showAdvanced && category && !isNovel && !isPoem && !isKids && !isColoring && !isRiddle && (
                <div className="space-y-3 p-4 bg-white/[0.02] border border-white/[0.06] rounded-2xl">
                  <p className="text-white/50 text-xs font-semibold uppercase tracking-wider">
                    {category.includes("Business") || category.includes("Entrepren") ? "💼 Configuration Business" :
                     category.includes("inance") || category.includes("nvestiss") ? "💰 Configuration Finance" :
                     category.includes("ant") && !category.includes("enfant") ? "🌿 Configuration Santé" :
                     category.includes("piritual") ? "✨ Configuration Spiritualité" :
                     category.includes("uisine") ? "🍳 Configuration Cuisine" :
                     category.includes("echnolog") ? "💻 Configuration Technologie" :
                     category.includes("veloppement") ? "🧠 Configuration Développement" :
                     "📖 Précisions"}
                  </p>
                  <div>
                    <label className="text-white/50 text-xs mb-1.5 block">
                      {category.includes("Business") || category.includes("Entrepren") ? "Audience cible & secteur" :
                       category.includes("inance") || category.includes("nvestiss") ? "Niveau & type d’investissement" :
                       category.includes("ant") && !category.includes("enfant") ? "Spécialité & public visé" :
                       category.includes("piritual") ? "Tradition & approche" :
                       category.includes("uisine") ? "Type de cuisine & régime" :
                       category.includes("echnolog") ? "Domaine technique & niveau" :
                       category.includes("veloppement") && category.includes("enfant") ? "Tranche d’âge & thème éducatif" :
                       category.includes("veloppement") ? "Problème central & transformation visée" :
                       "Détails supplémentaires"}
                    </label>
                    <input
                      value={categoryFocus}
                      onChange={e => setCategoryFocus(e.target.value)}
                      placeholder={
                        category.includes("Business") || category.includes("Entrepren")
                          ? "Ex: Entrepreneurs africains, secteur e-commerce, monétisation digitale..."
                        : category.includes("inance") || category.includes("nvestiss")
                          ? "Ex: Débutant, bourse africaine, budget 100$/mois, 0 risque..."
                        : category.includes("ant") && !category.includes("enfant")
                          ? "Ex: Nutrition, femmes 30-50 ans, perte de poids naturelle..."
                        : category.includes("piritual")
                          ? "Ex: Méditation zen, pratique quotidienne, débutants..."
                        : category.includes("uisine")
                          ? "Ex: Cuisine camerounaise, végétarien, niveau intermédiaire..."
                        : category.includes("echnolog")
                          ? "Ex: React.js, développeurs juniors, projets pratiques..."
                        : category.includes("veloppement") && category.includes("enfant")
                          ? "Ex: 4-7 ans, autonomie, activités Montessori..."
                        : "Ex: Contexte spécifique, audience précise, angle particulier..."
                      }
                      className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none placeholder-white/20"
                    />
                    <p className="text-white/30 text-xs mt-1">Ce contexte sera injecté dans chaque chapitre généré et régénéré</p>
                  </div>
                </div>
              )}

              {/* ── ROMAN / FICTION — config dédiée ── */}
              {isNovel && (
                <div className="space-y-4 p-4 bg-rose-500/5 border border-rose-500/20 rounded-2xl">
                  <p className="text-rose-300 text-xs font-semibold uppercase tracking-wider flex items-center gap-2">📖 Configuration Roman</p>

                  {/* Genre */}
                  <div>
                    <label className="text-white/50 text-xs mb-2 block">Genre narratif</label>
                    <select value={novelGenre} onChange={e => setNovelGenre(e.target.value)} className={selectClass} aria-label="Genre narratif">
                      {NOVEL_GENRE_FAMILIES.map(fam => (
                        <optgroup key={fam.family} label={fam.family}>
                          {fam.genres.map(({ name: g }) => <option key={g} value={g}>{g}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  {showAdvanced && (<>
                  {/* Univers */}
                  <div>
                    <label className="text-white/50 text-xs mb-1.5 block">Univers / Époque / Lieu</label>
                    <input value={novelUniverse} onChange={e => setNovelUniverse(e.target.value)}
                      placeholder="Ex: Paris des années 90, société dystopique futuriste, village africain contemporain..."
                      className={inputClass} />
                  </div>

                  {/* Personnages — dynamiques */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-white/50 text-xs">Personnages <span className="text-white/25">({novelCharacters.length})</span></label>
                      <button type="button" onClick={addNovelChar}
                        className="text-xs px-2 py-0.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 rounded-lg transition-all">
                        + Ajouter
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {novelCharacters.map((c, i) => (
                        <div key={i} className="flex items-start gap-1.5 p-2 rounded-xl border border-white/8 bg-black/20">
                          <div className="flex-1 grid grid-cols-5 gap-1">
                            <input value={c.role} onChange={e => updateNovelChar(i, "role", e.target.value)}
                              placeholder="Rôle" className="col-span-2 bg-black/30 border border-white/8 rounded-lg px-2 py-1.5 text-white/70 text-xs focus:outline-none focus:border-rose-500/40" />
                            <input value={c.name} onChange={e => updateNovelChar(i, "name", e.target.value)}
                              placeholder="Prénom" className="col-span-1 bg-black/30 border border-white/8 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:border-rose-500/40" />
                            <input value={c.desc} onChange={e => updateNovelChar(i, "desc", e.target.value)}
                              placeholder="Traits, motivations, secret..." className="col-span-2 bg-black/30 border border-white/8 rounded-lg px-2 py-1.5 text-white/60 text-xs focus:outline-none focus:border-rose-500/40" />
                          </div>
                          {novelCharacters.length > 1 && (
                            <button type="button" onClick={() => removeNovelChar(i)} className="text-white/20 hover:text-red-400 mt-1.5 shrink-0 transition-colors">✕</button>
                          )}
                        </div>
                      ))}
                    </div>
                    <p className="text-white/20 text-xs mt-1.5">💡 Si tu ne remplis pas tous les champs, l&apos;IA complètera les personnages selon l&apos;histoire</p>
                  </div>

                  {/* Plot Twists — dynamiques */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-white/50 text-xs">Plot Twists <span className="text-white/25">({novelTwists.length})</span></label>
                      {novelTwists.length < 4 && (
                        <button type="button" onClick={addNovelTwist}
                          className="text-xs px-2 py-0.5 bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 rounded-lg transition-all">
                          + Ajouter
                        </button>
                      )}
                    </div>
                    {novelTwists.length === 0 && (
                      <p className="text-white/25 text-xs italic">Aucun plot twist — l&apos;IA décidera selon le genre</p>
                    )}
                    <div className="space-y-1.5">
                      {novelTwists.map((t, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <textarea value={t} onChange={e => updateNovelTwist(i, e.target.value)} rows={2}
                            placeholder={`Ex: ${i === 0 ? "Le personnage découvre que son allié est l'ennemi..." : "La vérité sur le passé du protagoniste change tout..."}`}
                            className={`flex-1 ${inputClass} resize-none text-xs`} />
                          <button type="button" onClick={() => removeNovelTwist(i)} className="text-white/20 hover:text-red-400 mt-2 shrink-0 transition-colors">✕</button>
                        </div>
                      ))}
                    </div>
                    {novelTwists.length > 0 && (
                      <p className="text-white/20 text-xs mt-1.5">💡 L&apos;IA placera les twists aux moments les plus percutants selon la structure narrative</p>
                    )}
                  </div>

                  {/* Thème */}
                  <div>
                    <label className="text-white/50 text-xs mb-1.5 block">Thème central et ambiance du roman</label>
                    <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2}
                      placeholder="Ex: Trahison, rédemption et identité dans une ville corrompue. Ambiance sombre et psychologique..." className={`${inputClass} resize-none`} />
                  </div>
                  </>)}

                </div>
              )}

              {!isNovel && (
                <div>
                  <label className="text-white/60 text-sm mb-2 block">Brief (optionnel)</label>
                  <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3}
                    placeholder="Décris ton audience, le ton, le message principal..." className={`${inputClass} resize-none`} />
                </div>
              )}
              {showAdvanced && (<>
              <div className="space-y-3">
                {!isPoem && (
                  <div>
                    <label className="text-white/60 text-sm mb-2 block">Structure d&apos;écriture</label>
                    <select value={structureId} onChange={e => setStructureId(e.target.value)} className={inputClass}>
                      {(isNovel ? FICTION_STRUCTURES : NONFICTION_STRUCTURES).map(st => (
                        <option key={st.id} value={st.id} className="bg-[#111]">{st.label}</option>
                      ))}
                    </select>
                    <p className="text-white/30 text-xs mt-1">
                      {(isNovel ? FICTION_STRUCTURES : NONFICTION_STRUCTURES).find(st => st.id === structureId)?.hint || "La structure la plus adaptée sera choisie"}
                    </p>
                  </div>
                )}
                <div className={`grid gap-3 ${isNovel ? "grid-cols-3" : isPoem ? "grid-cols-1" : "grid-cols-2"}`}>
                  <div>
                    <label htmlFor="chapter-count" className="text-white/60 text-xs mb-1.5 block">{isPoem ? "Poèmes" : formatFor(category)?.unit || "Chapitres"}</label>
                    <input id="chapter-count" type="number" min={3} max={40} value={chapterCount} onChange={e => setChapterCount(e.target.value)}
                      placeholder="Auto" className={inputClass} />
                  </div>
                  {!isPoem && (
                    <div>
                      <label htmlFor="part-count" className="text-white/60 text-xs mb-1.5 block">Parties / saisons</label>
                      <input id="part-count" type="number" min={1} max={8} value={partCount} onChange={e => setPartCount(e.target.value)}
                        placeholder="Auto" className={inputClass} />
                    </div>
                  )}
                  {isNovel && (
                    <div>
                      <label htmlFor="twist-count" className="text-white/60 text-xs mb-1.5 block">Plot twists</label>
                      <input id="twist-count" type="number" min={0} max={6} value={twistCount} onChange={e => setTwistCount(e.target.value)}
                        placeholder="Auto" className={inputClass} />
                    </div>
                  )}
                </div>
                <p className="text-white/25 text-xs">Laisse « Auto » pour un nombre différent à chaque livre ; les twists écrits plus haut sont toujours placés.</p>
              </div>
              </>)}

              {!isPoem && (
                <div className="space-y-3">
                  {showAdvanced && <div>
                    <label className="text-white/60 text-sm mb-2 block">Thèmes à traiter (optionnel)</label>
                    <input value={themes} onChange={e => setThemes(e.target.value)}
                      placeholder={isNovel ? "Ex: exil, filiation, pardon, ambition" : "Ex: discipline, gestion du temps, confiance en soi"}
                      className={inputClass} />
                  </div>}
                  {(isNovel || showAdvanced) && <div>
                    <label className="text-white/60 text-sm mb-2 block">
                      {isNovel ? "Scénario / trame de l'histoire (optionnel)" : "Déroulé / scénario du livre (optionnel)"}
                    </label>
                    <textarea value={scenario} onChange={e => setScenario(e.target.value)} rows={5}
                      placeholder={isNovel
                        ? "Raconte l'histoire dans les grandes lignes : début, rebondissements, fin. Le plan la suivra dans l'ordre et l'IA complétera le reste."
                        : "Décris le parcours du lecteur : point de départ, étapes, transformation finale. Le plan suivra cet ordre."}
                      className={`${inputClass} resize-y`} />
                    <p className="text-white/25 text-xs mt-1">{scenario.length}/4000 caractères · chaque chapitre recevra sa propre feuille de route, modifiable avant l&apos;écriture.</p>
                  </div>}
                </div>
              )}
              <button type="button" onClick={() => setShowAdvanced(v => !v)} aria-expanded={showAdvanced}
                className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-white/10 text-white/60 text-sm hover:text-white hover:border-white/20 transition-colors">
                <span>{showAdvanced ? "Masquer les options avancées" : "Options avancées (facultatif) : style, auteur, structure, nombre de chapitres…"}</span>
                <ChevronRight size={14} className={`transition-transform ${showAdvanced ? "rotate-90" : ""}`} />
              </button>
              <button onClick={generatePlan} disabled={!title || generating}
                className="flex items-center gap-2 px-6 py-3 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 text-white rounded-xl font-medium transition-colors">
                {generating ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                {isPoem ? "Générer le recueil" : "Générer le plan"} <ChevronRight size={16} />
              </button>
            </div>
          )}

    </>
  );
}
