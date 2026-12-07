"use client";
import { useState, useEffect } from "react";
import {
  Lightbulb, Sparkles, Loader2, Copy, BookOpen, Check, X, ChevronRight, Globe, Search, Library, User,
  PenTool, Feather, ListOrdered, Target, TrendingUp, Shuffle, Star,
} from "lucide-react";
import { getBooks, type Book } from "@/lib/books";
import { absorbStyle } from "@/lib/styles";
import { CATEGORIES } from "@/lib/categories";
import { callWrite, errorMessage } from "@/lib/api";
import { useRouter } from "next/navigation";
import { PREFILL_KEY } from "@/lib/studioOptions";
import type { BookResult } from "@/app/api/search-books/route";

const MAX_SOURCES = Infinity; // pas de limite au nombre de livres sources
const STORE_KEY = "bookautomator_inspire"; // sélection, options et derniers résultats, gardés entre les visites
const FAV_KEY = "bookautomator_inspire_favorites"; // idées gardées, avec ce qu'il faut pour remplir le Studio plus tard
const MAX_FAVS = 100;

type SourceTab = "idea" | "world" | "mine";
/** measured = style mesuré sur le texte réel ; known = méthode décrite à partir de ce qu'on sait de l'auteur. */
type StyleState = "loading" | "measured" | "known" | "error";

interface SelectedSource {
  id: string;
  title: string;
  author: string;
  category: string;
  summary: string;
  origin: "mine" | "world";
  style?: string;     // profil stylistique mesuré (ou extrait réel pour mes livres)
  styleId?: string;   // identifiant dans « Mes styles » (transmis au Studio)
  styleState: StyleState;
}

interface Method {
  source: string; author: string; structure: string; narration: string; voice: string; signature: string[]; confidence: string;
}
interface Idea {
  title: string; category: string; concept: string; methodApplied: string; inspiredBy: string[];
  twist: string; chapters: string[]; audience: string; potential: string;
}
interface WritingStyle { name: string; how: string; why: string }
interface Writer { name: string; works: string[]; why: string }
interface InspireResult { methods: Method[]; ideas: Idea[]; styles?: WritingStyle[]; authors?: Writer[]; authorsVerified?: boolean; fromIdea?: string }
/** Idée gardée : l'idée et son contexte (méthodes, styles, idée de départ) pour « Écrire ce livre » plus tard. */
interface FavIdea { idea: Idea; methods: Method[]; styles?: WritingStyle[]; fromIdea?: string; styleId?: string; savedAt: number }
interface WriteContext { methods: Method[]; styles?: WritingStyle[]; fromIdea?: string; styleId?: string }

const makeFav = (idea: Idea, ctx: WriteContext): FavIdea => ({ idea, ...ctx, savedAt: Date.now() });

function loadFavs(): FavIdea[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter(f => f?.idea?.title) : [];
  } catch { return []; }
}

interface Stored { selected: SelectedSource[]; result: InspireResult | null; newCategory: string; newAudience: string; myIdea?: string }

function loadStored(): Stored | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/** Texte brut des résultats, pour le bouton Copier. */
function resultAsText(r: InspireResult): string {
  const methods = r.methods.map(m => `${m.author || m.source}\nStructure : ${m.structure}\nNarration : ${m.narration}\nVoix : ${m.voice}\nProcédés : ${m.signature.join(" ; ")}`);
  const ideas = r.ideas.map((x, i) => `${i + 1}. ${x.title} (${x.category})\n${x.concept}\nMéthode appliquée : ${x.methodApplied}\nTwist : ${x.twist}\nPlan :\n${x.chapters.map((c, j) => `  ${j + 1}. ${c}`).join("\n")}\nCible : ${x.audience}\nPotentiel : ${x.potential}`);
  return `MÉTHODES D'ÉCRITURE\n\n${methods.join("\n\n")}\n\nIDÉES\n\n${ideas.join("\n\n")}`;
}

const CONFIDENCE_LABEL: Record<string, string> = { "mesurée": "Mesurée sur le texte", "connue": "Méthode connue", "déduite": "Déduite du genre" };

export default function InspirePage() {
  const router = useRouter();
  const [myBooks, setMyBooks] = useState<Book[]>([]);

  const [sourceTab, setSourceTab] = useState<SourceTab>("idea");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchType, setSearchType] = useState<"author" | "title" | "subject">("author");
  const [searchLoading, setSearchLoading] = useState(false);
  const [worldBooks, setWorldBooks] = useState<BookResult[]>([]);
  const [worldSearched, setWorldSearched] = useState(false);

  const [selected, setSelected] = useState<SelectedSource[]>([]);
  const [newCategory, setNewCategory] = useState("");
  const [newAudience, setNewAudience] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<InspireResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [restored, setRestored] = useState(false);
  const [myIdea, setMyIdea] = useState("");
  const [writingIdx, setWritingIdx] = useState<string | null>(null); // "r-3" = idée 3 du résultat, "f-0" = idée gardée 0
  const [favs, setFavs] = useState<FavIdea[]>([]);

  // Chargement unique depuis le navigateur (après le rendu serveur).
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- lecture initiale de localStorage, indisponible au rendu serveur */
    setMyBooks(getBooks());
    const s = loadStored();
    if (s) {
      // Une analyse interrompue (page fermée pendant la lecture du texte) repasse en « méthode connue ».
      setSelected((s.selected || []).map(x => (x.styleState === "loading" ? { ...x, styleState: "known" } : x)));
      setResult(s.result || null);
      setNewCategory(s.newCategory || "");
      setNewAudience(s.newAudience || "");
      setMyIdea(s.myIdea || "");
    }
    setFavs(loadFavs());
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!restored) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ selected, result, newCategory, newAudience, myIdea } satisfies Stored));
    } catch { /* stockage plein : la page marche, sans mémoire */ }
  }, [restored, selected, result, newCategory, newAudience, myIdea]);

  const searchWorld = async (query = searchQuery, type = searchType) => {
    if (!query.trim()) return;
    setSearchLoading(true);
    setWorldBooks([]);
    setWorldSearched(false);
    setError("");
    try {
      const res = await fetch(`/api/search-books?q=${encodeURIComponent(query.trim())}&type=${type}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) setError(typeof data.error === "string" ? data.error : "La recherche dans les bibliothèques en ligne a échoué, réessaie.");
      setWorldBooks(data.books || []);
      setWorldSearched(true);
    } catch { setError("Impossible de joindre les bibliothèques en ligne."); }
    setSearchLoading(false);
  };

  const updateSource = (id: string, patch: Partial<SelectedSource>) =>
    setSelected(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)));
  const remove = (id: string) => setSelected(prev => prev.filter(s => s.id !== id));

  const toggleMine = (book: Book) => {
    const id = `mine-${book.id}`;
    if (selected.some(s => s.id === id)) return remove(id);
    if (selected.length >= MAX_SOURCES) return;
    // Un extrait réel du livre : l'IA en déduit la méthode d'écriture.
    const excerpt = book.chapters.map(c => c.content).join("\n\n").slice(0, 1500);
    setSelected(prev => [...prev, {
      id, title: book.title, author: book.authorName || "moi", category: book.category,
      summary: book.description || "", style: excerpt ? `Extrait du livre :\n${excerpt}` : undefined,
      origin: "mine", styleState: excerpt ? "measured" : "known",
    }]);
  };

  const toggleWorld = async (book: BookResult) => {
    const id = `world-${book.id}`;
    if (selected.some(s => s.id === id)) return remove(id);
    if (selected.length >= MAX_SOURCES) return;
    const sourceId = book.styleSourceId;
    setSelected(prev => [...prev, {
      id, title: book.title, author: book.authors.join(", "),
      category: book.subjects.slice(0, 2).join(", ") || "Littérature",
      summary: `${book.year ? `${book.year}. ` : ""}${book.subjects.slice(0, 3).join(", ")}`,
      origin: "world", styleState: sourceId ? "loading" : "known",
    }]);
    if (!sourceId) return;
    // Livre libre de droits : on mesure le style sur le texte réel (et il rejoint « Mes styles »).
    try {
      const style = await absorbStyle(sourceId);
      updateSource(id, { style: style.styleDescription, styleId: style.id, styleState: "measured" });
    } catch {
      updateSource(id, { styleState: "error" });
    }
  };

  const analysing = selected.some(s => s.styleState === "loading");

  const ideaMode = sourceTab === "idea";
  const canRun = ideaMode ? myIdea.trim().length >= 15 : selected.length > 0 && !analysing;

  const run = async () => {
    if (!canRun || loading) return;
    setLoading(true);
    setError("");
    try {
      const data = ideaMode
        ? await callWrite<InspireResult>({ action: "idea_inspiration", idea: myIdea, newCategory, newAudience,
          books: selected.map(s => ({ title: s.title, author: s.author, category: s.category, summary: s.summary, style: s.style })) })
        : await callWrite<InspireResult>({
          action: "book_inspiration",
          books: selected.map(s => ({ title: s.title, author: s.author, category: s.category, summary: s.summary, style: s.style })),
          newCategory,
          newAudience,
        });
      setResult({ methods: data.methods || [], ideas: data.ideas || [], styles: data.styles, authors: data.authors, authorsVerified: data.authorsVerified, fromIdea: ideaMode ? myIdea : undefined });
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  };

  // « Écrire ce livre » : l'IA remplit toute la fiche du Studio pour cette idée, puis le Studio s'ouvre pré-rempli.
  const currentContext = (): WriteContext | null => result && {
    methods: result.methods, styles: result.styles, fromIdea: result.fromIdea,
    styleId: selected.find(s => s.styleId)?.styleId,
  };

  const writeIdea = async (idea: Idea, key: string, ctx: WriteContext | null) => {
    if (!ctx || writingIdx !== null) return;
    setWritingIdx(key);
    setError("");
    try {
      const { prefill } = await callWrite<{ prefill: unknown }>({
        action: "inspire_studio", idea, methods: ctx.methods, styles: ctx.styles, userIdea: ctx.fromIdea, styleId: ctx.styleId,
      });
      sessionStorage.setItem(PREFILL_KEY, JSON.stringify(prefill));
      router.push("/studio?prefill=1");
    } catch (e) {
      setError(errorMessage(e));
      setWritingIdx(null);
    }
  };

  const saveFavs = (next: FavIdea[]) => {
    setFavs(next);
    try { localStorage.setItem(FAV_KEY, JSON.stringify(next)); } catch { setError("Stockage du navigateur plein : idée non gardée."); }
  };
  const isFav = (idea: Idea) => favs.some(f => f.idea.title === idea.title);
  const toggleFav = (idea: Idea) => {
    const ctx = currentContext();
    if (isFav(idea)) saveFavs(favs.filter(f => f.idea.title !== idea.title));
    else if (ctx) saveFavs([makeFav(idea, ctx), ...favs].slice(0, MAX_FAVS));
  };

  const copy = () => {
    if (!result) return;
    navigator.clipboard.writeText(resultAsText(result)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const card = "bg-white/[0.03] border border-white/[0.06] rounded-2xl";

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
            <Lightbulb size={20} className="text-white" />
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Mode Inspiration</h1>
        </div>
        <p className="text-white/50">
          Décris ton idée ou choisis autant de livres que tu veux · l&apos;IA dégage les styles et les méthodes des écrivains, puis 10 idées qui remplissent le Studio
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 md:gap-8">
        {/* ── Sources ── */}
        <div className="space-y-4">
          <div className="flex gap-2 p-1 bg-white/[0.03] border border-white/[0.06] rounded-xl w-fit" role="tablist">
            {([["idea", PenTool, "Mon idée"], ["world", Globe, "Livres du monde"], ["mine", Library, "Mes livres"]] as const).map(([tab, Icon, label]) => (
              <button key={tab} role="tab" aria-selected={sourceTab === tab} onClick={() => setSourceTab(tab)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${sourceTab === tab ? "bg-amber-500 text-white" : "text-white/40 hover:text-white"}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          {ideaMode && (
            <div className={`${card} p-4 space-y-2`}>
              <label htmlFor="my-idea" className="text-white/60 text-sm block">Ton idée, écrite clairement</label>
              <textarea id="my-idea" value={myIdea} onChange={e => setMyIdea(e.target.value)} rows={8}
                placeholder="Ex : une famille de pêcheurs de Saint-Louis du Sénégal voit la mer avaler son quartier ; la fille aînée décide de raconter l'histoire de chaque maison avant qu'elle disparaisse…"
                className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm placeholder-white/25 focus:outline-none focus:border-amber-500/50 resize-y" />
              <p className="text-white/30 text-xs">L&apos;IA propose les styles d&apos;écriture qui la servent, les écrivains et les œuvres dans cette veine, puis 10 idées de livres prêtes pour le Studio.</p>
              <p className="text-white/30 text-xs">{selected.length
                ? `Tes ${selected.length} livre(s) choisi(s) servent aussi de modèles : leurs auteurs font partie des écrivains de référence.`
                : "Tu peux aussi choisir des livres modèles, autant que tu veux, dans « Livres du monde » ou « Mes livres » : ton idée sera écrite à leur manière."}</p>
            </div>
          )}

          {sourceTab === "world" && (
            <div className={`${card} p-4 space-y-3`}>
              <div className="flex gap-2">
                {(["author", "title", "subject"] as const).map(t => {
                  const Icon = { author: User, title: BookOpen, subject: Library }[t];
                  return (
                    <button key={t} onClick={() => setSearchType(t)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${searchType === t ? "bg-amber-500/20 border-amber-500/30 text-amber-300" : "border-white/[0.06] text-white/40 hover:border-white/10 hover:text-white"}`}>
                      <Icon size={11} /> {{ author: "Auteur", title: "Titre", subject: "Sujet" }[t]}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
                  <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} onKeyDown={e => e.key === "Enter" && searchWorld()}
                    aria-label="Rechercher un livre"
                    placeholder={searchType === "author" ? "Victor Hugo, Amin Maalouf…" : searchType === "title" ? "Le Prophète, Les Misérables…" : "amour, exil, philosophie…"}
                    className="w-full bg-white/5 border border-white/10 rounded-xl pl-8 pr-3 py-2.5 text-white placeholder-white/25 text-sm focus:outline-none focus:border-amber-500/50" />
                </div>
                <button onClick={() => searchWorld()} disabled={searchLoading || !searchQuery.trim()} aria-label="Lancer la recherche"
                  className="px-4 py-2.5 bg-amber-500/20 border border-amber-500/30 hover:bg-amber-500/30 disabled:opacity-40 text-amber-300 rounded-xl text-sm">
                  {searchLoading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                </button>
              </div>

              {searchLoading && <p className="py-6 text-center text-white/30 text-xs"><Loader2 size={20} className="text-amber-400 animate-spin mx-auto mb-2" />Gutenberg, Internet Archive, Wikisource, Open Library…</p>}
              {!searchLoading && worldSearched && !worldBooks.length && <p className="text-white/30 text-sm text-center py-6">Aucun résultat pour « {searchQuery} »</p>}
              {!searchLoading && worldBooks.length > 0 && (
                <div className="space-y-1.5 max-h-96 overflow-y-auto">
                  <p className="text-white/30 text-xs">{worldBooks.length} livres · <Feather size={10} className="inline text-emerald-400" /> = style mesurable sur le texte</p>
                  {worldBooks.map((book, i) => {
                    const isSel = selected.some(s => s.id === `world-${book.id}`);
                    const maxed = selected.length >= MAX_SOURCES && !isSel;
                    return (
                      <button key={`${book.id}-${i}`} onClick={() => toggleWorld(book)} disabled={maxed} aria-pressed={isSel}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all border ${isSel ? "bg-amber-500/15 border-amber-500/30" : maxed ? "opacity-40 border-white/[0.04]" : "border-white/[0.06] hover:border-white/10 hover:bg-white/[0.03]"}`}>
                        {book.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={book.coverUrl} alt="" className="w-7 h-10 object-cover rounded border border-white/10 shrink-0"
                            onError={e => { (e.target as HTMLImageElement).style.display = "none"; }} />
                        ) : <div className="w-7 h-10 rounded bg-white/5 border border-white/10 shrink-0" />}
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium truncate ${isSel ? "text-amber-200" : "text-white/70"}`}>{book.title}</p>
                          <p className="text-white/30 text-xs truncate">{book.authors.join(", ")}{book.year ? ` · ${book.year}` : ""}</p>
                        </div>
                        {book.styleSourceId && <Feather size={12} className="text-emerald-400 shrink-0" aria-label="Style mesurable" />}
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isSel ? "bg-amber-500 border-amber-500" : "border-white/20"}`}>
                          {isSel && <Check size={10} className="text-white" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {!worldSearched && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {["Victor Hugo", "Amin Maalouf", "Aimé Césaire", "Khalil Gibran", "Agatha Christie"].map(s => (
                    <button key={s} onClick={() => { setSearchQuery(s); setSearchType("author"); void searchWorld(s, "author"); }}
                      className="px-2.5 py-1 bg-white/[0.03] border border-white/[0.06] rounded-lg text-xs text-white/40 hover:text-white/70">{s}</button>
                  ))}
                </div>
              )}
            </div>
          )}

          {sourceTab === "mine" && (
            <div className={`${card} p-4 space-y-1.5 max-h-96 overflow-y-auto`}>
              {!myBooks.length ? (
                <div className="py-8 text-center">
                  <p className="text-white/30 text-sm mb-3">Aucun livre dans ta bibliothèque</p>
                  <button onClick={() => router.push("/studio")} className="px-4 py-2 bg-purple-500/20 border border-purple-500/30 text-purple-300 rounded-xl text-sm">Créer un livre</button>
                </div>
              ) : myBooks.map(book => {
                const isSel = selected.some(s => s.id === `mine-${book.id}`);
                const maxed = selected.length >= MAX_SOURCES && !isSel;
                return (
                  <button key={book.id} onClick={() => toggleMine(book)} disabled={maxed} aria-pressed={isSel}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left border ${isSel ? "bg-amber-500/15 border-amber-500/30" : maxed ? "opacity-40 border-white/[0.04]" : "border-white/[0.06] hover:border-white/10"}`}>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium truncate ${isSel ? "text-amber-200" : "text-white/70"}`}>{book.title}</p>
                      <p className="text-white/30 text-xs">{book.category} · {book.chapters.length} chapitres</p>
                    </div>
                    <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isSel ? "bg-amber-500 border-amber-500" : "border-white/20"}`}>
                      {isSel && <Check size={10} className="text-white" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {selected.length > 0 && (
            <div className="bg-amber-500/[0.06] border border-amber-500/15 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-amber-300 text-xs font-medium">{selected.length} source{selected.length > 1 ? "s" : ""} · gardées même si tu quittes la page</p>
                <button onClick={() => setSelected([])} className="text-white/30 hover:text-white/60 text-xs">Tout retirer</button>
              </div>
              <ul className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {selected.map(s => (
                  <li key={s.id} className="flex items-center gap-2 bg-black/20 rounded-lg px-2.5 py-1.5">
                    {s.origin === "world" ? <Globe size={11} className="text-amber-400 shrink-0" /> : <Library size={11} className="text-amber-400 shrink-0" />}
                    <span className="text-amber-100 text-xs truncate flex-1">{s.title}{s.author && s.origin === "world" ? ` — ${s.author}` : ""}</span>
                    <span className={`text-[10px] shrink-0 ${s.styleState === "measured" ? "text-emerald-300" : s.styleState === "error" ? "text-red-300" : "text-white/40"}`}>
                      {s.styleState === "loading" ? <><Loader2 size={10} className="inline animate-spin" /> lecture du texte…</>
                        : s.styleState === "measured" ? "style mesuré"
                        : s.styleState === "error" ? "texte illisible · méthode connue" : "méthode connue de l'auteur"}
                    </span>
                    <button onClick={() => remove(s.id)} aria-label={`Retirer ${s.title}`} className="text-amber-400/60 hover:text-amber-300"><X size={11} /></button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={`${card} p-4 space-y-3`}>
            <select value={newCategory} onChange={e => setNewCategory(e.target.value)} aria-label="Catégorie souhaitée"
              className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
              <option value="">Catégorie : au choix de l&apos;IA</option>
              {CATEGORIES.map(c => <option key={c}>{c}</option>)}
            </select>
            <input value={newAudience} onChange={e => setNewAudience(e.target.value)} aria-label="Audience cible"
              placeholder="Audience cible (facultatif)"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/25 text-sm focus:outline-none focus:border-amber-500/50" />
          </div>

          <button onClick={run} disabled={loading || !canRun}
            className="w-full flex items-center justify-center gap-2 py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 disabled:opacity-40 text-white rounded-xl font-semibold">
            {loading || analysing ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            {loading ? (ideaMode ? "Recherche des styles et des écrivains…" : "Analyse des méthodes…") : !ideaMode && analysing ? "Lecture des textes en cours…" : ideaMode ? "Trouver styles, écrivains et 10 idées" : `Analyser et proposer 10 idées (${selected.length})`}
          </button>
          {error && <p className="text-red-300 text-sm">{error}</p>}
        </div>

        {/* ── Résultats ── */}
        <div className="space-y-4 min-w-0">
          {favs.length > 0 && (
            <details className={`${card} p-4`} open={!result}>
              <summary className="text-white font-semibold text-sm cursor-pointer flex items-center gap-2"><Star size={14} className="text-amber-300 fill-amber-300" /> Idées gardées ({favs.length})</summary>
              <ul className="mt-3 space-y-2">
                {favs.map((f, k) => (
                  <li key={`${f.idea.title}-${f.savedAt}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-white text-sm font-medium truncate">{f.idea.title}</p>
                      <p className="text-white/35 text-xs truncate">{f.idea.category} · gardée le {new Date(f.savedAt).toLocaleDateString("fr-FR")}{f.fromIdea ? " · depuis ton idée" : ""}</p>
                    </div>
                    <button onClick={() => writeIdea(f.idea, `f-${k}`, f)} disabled={writingIdx !== null}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/20 border border-purple-500/30 hover:bg-purple-500/30 disabled:opacity-50 text-purple-200 rounded-lg text-xs">
                      {writingIdx === `f-${k}` ? <><Loader2 size={12} className="animate-spin" /> Remplissage…</> : <><BookOpen size={12} /> Écrire ce livre</>}
                    </button>
                    <button onClick={() => saveFavs(favs.filter((_, j) => j !== k))} aria-label={`Retirer ${f.idea.title} des idées gardées`} className="p-1.5 text-white/30 hover:text-red-300"><X size={12} /></button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!result ? (
            <div className={`${card} flex flex-col items-center justify-center py-20 px-6 text-center`}>
              <Lightbulb size={52} className="text-white/10 mb-4" />
              <p className="text-white/30 text-sm">Les styles, les écrivains, leurs méthodes et les idées apparaîtront ici</p>
            </div>
          ) : (
            <>
              {!!result.styles?.length && (
                <section className="space-y-2">
                  <h2 className="text-white font-semibold flex items-center gap-2"><Feather size={15} className="text-amber-400" /> Styles d&apos;écriture pour ton idée</h2>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                    {result.styles.map((st, i) => (
                      <article key={i} className={`${card} p-4 space-y-1.5`}>
                        <p className="text-amber-200 font-medium text-sm">{st.name}</p>
                        <p className="text-white/65 text-xs leading-relaxed">{st.how}</p>
                        {st.why && <p className="text-white/40 text-xs leading-relaxed">↳ {st.why}</p>}
                      </article>
                    ))}
                  </div>
                </section>
              )}
              {!!result.authors?.length && (
                <section className="space-y-2">
                  <h2 className="text-white font-semibold flex items-center gap-2"><User size={15} className="text-amber-400" /> Écrivains dans cette veine</h2>
                  <p className="text-white/35 text-xs">{result.authorsVerified === false ? "Catalogue Open Library injoignable : œuvres non vérifiées, à contrôler." : "Chaque œuvre a été retrouvée dans le catalogue Open Library ; les titres introuvables ont été retirés."}</p>
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                    {result.authors.map((au, i) => (
                      <article key={i} className={`${card} p-4 space-y-1.5`}>
                        <p className="text-white font-medium text-sm">{au.name}</p>
                        {au.works.length > 0 && <p className="text-amber-200/80 text-xs italic">{au.works.join(" · ")}</p>}
                        {au.why && <p className="text-white/55 text-xs leading-relaxed">{au.why}</p>}
                      </article>
                    ))}
                  </div>
                </section>
              )}
              <div className="flex items-center justify-between">
                <h2 className="text-white font-semibold flex items-center gap-2"><PenTool size={15} className="text-amber-400" /> Méthodes d&apos;écriture</h2>
                <div className="flex gap-2">
                  <button onClick={copy} className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-lg text-xs">
                    {copied ? <><Check size={11} className="text-emerald-400" /> Copié</> : <><Copy size={11} /> Copier</>}
                  </button>
                  <button onClick={() => setResult(null)} className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/40 rounded-lg text-xs">Effacer</button>
                </div>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {result.methods.map((m, i) => (
                  <article key={i} className={`${card} p-4 space-y-2`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-white font-medium text-sm">{m.author || "Auteur"}</p>
                        <p className="text-white/35 text-xs truncate">{m.source}</p>
                      </div>
                      {m.confidence && (
                        <span className={`text-[10px] px-2 py-0.5 rounded-full shrink-0 ${m.confidence === "mesurée" ? "bg-emerald-500/15 text-emerald-300" : m.confidence === "connue" ? "bg-sky-500/15 text-sky-300" : "bg-white/5 text-white/40"}`}>
                          {CONFIDENCE_LABEL[m.confidence] || m.confidence}
                        </span>
                      )}
                    </div>
                    <dl className="text-xs space-y-1.5">
                      {([["Structure", m.structure], ["Narration", m.narration], ["Voix & rythme", m.voice]] as const).filter(([, v]) => v).map(([k, v]) => (
                        <div key={k}><dt className="text-amber-300/80 font-medium">{k}</dt><dd className="text-white/60 leading-relaxed">{v}</dd></div>
                      ))}
                    </dl>
                    {m.signature.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {m.signature.map((t, j) => <span key={j} className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-200/90 border border-amber-500/15">{t}</span>)}
                      </div>
                    )}
                  </article>
                ))}
              </div>

              <h2 className="text-white font-semibold flex items-center gap-2 pt-2"><Lightbulb size={15} className="text-amber-400" /> {result.ideas.length} idées qui appliquent ces méthodes</h2>
              {result.ideas.map((idea, i) => (
                <article key={i} className={`${card} p-5 space-y-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-white/30 text-xs">Idée {i + 1}{idea.category ? ` · ${idea.category}` : ""}</p>
                      <h3 className="text-white text-lg font-bold leading-snug">{idea.title}</h3>
                    </div>
                    <div className="flex gap-2 shrink-0">
                    <button onClick={() => toggleFav(idea)} aria-pressed={isFav(idea)} title={isFav(idea) ? "Retirer des idées gardées" : "Garder cette idée pour plus tard"}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border ${isFav(idea) ? "bg-amber-500/20 border-amber-500/40 text-amber-200" : "bg-white/5 border-white/10 text-white/60 hover:text-white"}`}>
                      <Star size={12} className={isFav(idea) ? "fill-amber-300 text-amber-300" : ""} /> {isFav(idea) ? "Gardée" : "Garder"}
                    </button>
                    <button onClick={() => writeIdea(idea, `r-${i}`, currentContext())} disabled={writingIdx !== null}
                      className="flex items-center gap-1.5 px-3 py-2 bg-purple-500/20 border border-purple-500/30 hover:bg-purple-500/30 disabled:opacity-50 text-purple-200 rounded-xl text-xs font-medium shrink-0">
                      {writingIdx === `r-${i}` ? <><Loader2 size={12} className="animate-spin" /> Remplissage du Studio…</> : <><BookOpen size={12} /> Écrire ce livre <ChevronRight size={12} /></>}
                    </button>
                    </div>
                  </div>
                  <p className="text-white/70 text-sm leading-relaxed">{idea.concept}</p>
                  {idea.methodApplied && (
                    <div className="border-l-2 border-amber-500/50 pl-3">
                      <p className="text-amber-300/80 text-xs font-medium flex items-center gap-1.5"><Feather size={11} /> Méthode appliquée</p>
                      <p className="text-white/60 text-sm leading-relaxed">{idea.methodApplied}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {idea.chapters.length > 0 && (
                      <div>
                        <p className="text-white/40 text-xs font-medium flex items-center gap-1.5 mb-1"><ListOrdered size={11} /> Plan</p>
                        <ol className="text-white/60 text-xs space-y-0.5 list-decimal list-inside">{idea.chapters.map((c, j) => <li key={j}>{c}</li>)}</ol>
                      </div>
                    )}
                    <div className="space-y-2 text-xs">
                      {idea.twist && <p className="text-white/60"><Shuffle size={11} className="inline text-white/40 mr-1" /><span className="text-white/40">Twist :</span> {idea.twist}</p>}
                      {idea.audience && <p className="text-white/60"><Target size={11} className="inline text-white/40 mr-1" /><span className="text-white/40">Cible :</span> {idea.audience}</p>}
                      {idea.potential && <p className="text-white/60"><TrendingUp size={11} className="inline text-white/40 mr-1" /><span className="text-white/40">Potentiel :</span> {idea.potential}</p>}
                    </div>
                  </div>
                  {idea.inspiredBy.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {idea.inspiredBy.map((t, j) => <span key={j} className="text-[11px] px-2 py-0.5 rounded-md bg-white/5 text-white/45">↳ {t}</span>)}
                    </div>
                  )}
                </article>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
