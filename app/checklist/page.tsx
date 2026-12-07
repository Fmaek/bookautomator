"use client";
import { useState, useEffect, useRef } from "react";
import {
  CheckSquare, CheckCircle, Circle, AlertCircle, ChevronRight, Sparkles,
  Loader2, BookOpen, XCircle, Wrench, ArrowRight, ChevronDown, ChevronUp
} from "lucide-react";
import { getBook, saveBook, saveChapterVersion, type Book } from "@/lib/books";
import { localChecks, missingInfo, copyrightPage, LOCAL_CHECK_IDS, type QcAsk } from "@/lib/qualityChecks";
import { callWrite, errorMessage } from "@/lib/api";
import { useBooks } from "@/lib/useBooks";

interface CheckItem { id: string; category: string; label: string; desc: string; done: boolean; critical: boolean }

interface AiResult { id: string; pass: boolean; note: string; fix?: string }

interface GenreElement {
  name: string;
  importance: "obligatoire" | "recommandé";
  present: boolean;
  note: string;
  fix: string | null;
}
interface GenreResult {
  genre: string;
  score: number;
  verdict: string;
  elements: GenreElement[];
}

const INITIAL_CHECKLIST: CheckItem[] = [
  { id: "c1", category: "Contenu", label: "Titre accrocheur et mémorable", desc: "Le titre doit clairement indiquer le bénéfice principal", done: false, critical: true },
  { id: "c2", category: "Contenu", label: "Introduction captivante", desc: "Les 3 premières pages doivent accrocher le lecteur", done: false, critical: true },
  { id: "c3", category: "Contenu", label: "Conclusion avec appel à l'action", desc: "Termine par un CTA clair", done: false, critical: false },
  { id: "c4", category: "Contenu", label: "Orthographe et grammaire vérifiées", desc: "Relecture complète ou outil de correction utilisé", done: false, critical: true },
  { id: "c5", category: "Contenu", label: "Table des matières incluse", desc: "Navigation facile, numéros de pages corrects", done: false, critical: false },
  { id: "cv1", category: "Couverture", label: "Couverture au format KDP (1600x2560px)", desc: "Dimensions exactes requises par Amazon KDP", done: false, critical: true },
  { id: "cv2", category: "Couverture", label: "Titre lisible en miniature", desc: "Vérifier sur mobile et en petit format", done: false, critical: true },
  { id: "cv3", category: "Couverture", label: "Nom de l'auteur visible", desc: "Police minimum 18px recommandée", done: false, critical: false },
  { id: "t1", category: "Technique", label: "Fichier au format EPUB ou PDF", desc: "EPUB préféré pour livres numériques", done: false, critical: true },
  { id: "t2", category: "Technique", label: "Métadonnées renseignées", desc: "Titre, auteur, description, catégorie, mots-clés", done: false, critical: true },
  { id: "t3", category: "Technique", label: "ISBN ou ASIN disponible", desc: "Draft2Digital offre un ISBN gratuit", done: false, critical: false },
  { id: "m1", category: "Marketing", label: "Prix défini (2.99€ à 9.99€ recommandé)", desc: "2.99€ = 70% royalties sur KDP", done: false, critical: true },
  { id: "m2", category: "Marketing", label: "Description de vente (blurb) rédigée", desc: "200-300 mots max, orientés bénéfices", done: false, critical: true },
  { id: "m3", category: "Marketing", label: "Mots-clés KDP recherchés (7 max)", desc: "Utilise les suggestions d'Amazon", done: false, critical: false },
  { id: "m4", category: "Marketing", label: "Catégories choisies (2 max sur KDP)", desc: "Catégories de niche pour mieux ranker", done: false, critical: false },
  { id: "l1", category: "Légal", label: "Page de copyright incluse", desc: "© [année] [Nom]. Tous droits réservés.", done: false, critical: true },
  { id: "l2", category: "Légal", label: "Sources citées si nécessaire", desc: "Citer les sources pour éviter le plagiat", done: false, critical: false },
];

/** Dimensions réelles de la couverture (data URL), pour le format KDP. */
const coverSize = (url?: string) => new Promise<{ w: number; h: number } | undefined>(resolve => {
  if (!url) return resolve(undefined);
  const img = new window.Image();
  img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
  img.onerror = () => resolve(undefined);
  img.src = url;
});

// L'IA ne lit que le texte : elle ne peut pas juger la lisibilité de la couverture en miniature, l'auteur la coche lui-même.
const MANUAL_CHECK_IDS = ["cv2"];

const ASK_LABELS:Record<QcAsk, string> = { authorName: "Nom d'auteur", price: "Prix (€)", isbn: "ISBN (laisser vide : Draft2Digital en donne un)" };

const CATEGORY_COLORS: Record<string, string> = {
  "Contenu": "text-purple-400", "Couverture": "text-pink-400",
  "Technique": "text-cyan-400", "Marketing": "text-orange-400", "Légal": "text-emerald-400",
};

export default function ChecklistPage() {
  const books = useBooks();
  const [selectedId, setSelectedId] = useState("");
  const [items, setItems] = useState<CheckItem[]>(INITIAL_CHECKLIST);
  const [aiResults, setAiResults] = useState<AiResult[]>([]);
  const [genreResult, setGenreResult] = useState<GenreResult | null>(null);
  const [loadingChecklist, setLoadingChecklist] = useState(false);
  const [loadingGenre, setLoadingGenre] = useState(false);
  const [error, setError] = useState("");
  const [aiMode, setAiMode] = useState(false);
  const [expandedFixes, setExpandedFixes] = useState<Set<string>>(new Set());
  const [expandedGenreItems, setExpandedGenreItems] = useState<Set<number>>(new Set());
  const [fillOpen, setFillOpen] = useState(false);
  const [info, setInfo] = useState<Record<QcAsk, string>>({ authorName: "", price: "", isbn: "" });
  const [fillMsg, setFillMsg] = useState("");
  const [filling, setFilling] = useState(false);
  const checkRun = useRef(0); // seule la dernière vérification lancée met à jour l'affichage (changement de livre rapide)
  const genreRun = useRef(0); // idem pour la conformité genre : sinon l'analyse d'un livre s'affiche sous un autre


  const book = books.find(b => b.id === selectedId);

  // Cases cochées gardées par livre ; le % rempli et le statut « prêt » sont enregistrés dans le livre.
  const storeKey = (id: string) => `bookautomator_checklist_${id}`;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronise le formulaire quand l'élément choisi change
    if (!selectedId) { setItems(INITIAL_CHECKLIST); return; }
    try {
      const doneIds: string[] = JSON.parse(localStorage.getItem(storeKey(selectedId)) || "[]");
      setItems(INITIAL_CHECKLIST.map(i => ({ ...i, done: doneIds.includes(i.id) })));
    } catch { setItems(INITIAL_CHECKLIST); }
  }, [selectedId]);

  const recordProgress = (donePct: number, criticalOk: boolean) => {
    if (!book) return;
    const status = criticalOk && book.status === "brouillon" ? "prêt" : book.status;
    saveBook({ ...book, checklistPct: donePct, status, updatedAt: new Date().toISOString() });
  };

  const applyItems = (next: CheckItem[]) => {
    setItems(next);
    if (!selectedId) return;
    try { localStorage.setItem(storeKey(selectedId), JSON.stringify(next.filter(i => i.done).map(i => i.id))); } catch { /* non bloquant */ }
    recordProgress(Math.round((next.filter(i => i.done).length / next.length) * 100), next.every(i => !i.critical || i.done));
  };

  const getBookContent = (b: Book) =>
    b.chapters.map(c => `${c.title}\n\n${c.content}`).join("\n\n---\n\n");

  const runChecklistAi = async (target: Book | undefined = book) => {
    if (!target) return;
    const run = ++checkRun.current;
    setLoadingChecklist(true);
    setError("");
    setAiMode(true);
    // Points vérifiables sans IA : affichés tout de suite.
    const local = localChecks(target, await coverSize(target.coverDataUrl));
    if (run !== checkRun.current) return;
    setAiResults(local);
    try {
      const data = await callWrite<{ results?: AiResult[] }>({
        action: "checklist_auto",
        bookTitle: target.title,
        category: target.category,
        chaptersContent: getBookContent(target),
        items: INITIAL_CHECKLIST.filter(i => !LOCAL_CHECK_IDS.includes(i.id) && !MANUAL_CHECK_IDS.includes(i.id)).map(i => ({ id: i.id, label: i.label, desc: i.desc })),
      });
      const all = [...local, ...(data.results ?? []).filter(r => !LOCAL_CHECK_IDS.includes(r.id) && !MANUAL_CHECK_IDS.includes(r.id))];
      if (run === checkRun.current) setAiResults(all);
      // Points sans résultat (ex. lisibilité de la miniature) : on garde ce que l'auteur a coché.
      let manualDone: string[] = [];
      try { manualDone = JSON.parse(localStorage.getItem(storeKey(target.id)) || "[]"); } catch { /* aucun coché */ }
      const passed = new Set([...all.filter(r => r.pass).map(r => r.id), ...manualDone.filter(id => !all.some(r => r.id === id))]);
      // Progression enregistrée sur le livre le plus récent (le remplissage vient peut-être de le modifier).
      const fresh = getBook(target.id) ?? target;
      const status = INITIAL_CHECKLIST.every(i => !i.critical || passed.has(i.id)) && fresh.status === "brouillon" ? "prêt" : fresh.status;
      saveBook({ ...fresh, checklistPct: Math.round((passed.size / INITIAL_CHECKLIST.length) * 100), status, updatedAt: new Date().toISOString() });
    } catch (e) { if (run === checkRun.current) setError(errorMessage(e)); }
    if (run === checkRun.current) setLoadingChecklist(false);
  };

  const chooseBook = (id: string) => {
    setSelectedId(id);
    genreRun.current++; setLoadingGenre(false);
    setAiResults([]); setGenreResult(null); setAiMode(false); setFillOpen(false); setFillMsg("");
    const b = books.find(x => x.id === id);
    if (b) {
      setInfo({ authorName: b.authorName || "", price: b.price != null ? String(b.price) : "", isbn: b.isbn || "" });
      void runChecklistAi(b); // vérification automatique dès le choix du livre
    }
  };

  /** Complète ce qui manque : infos données par l'auteur, métadonnées et copyright rédigés, corrections de contenu par l'IA. */
  const fillMissing = async () => {
    const start = book && getBook(book.id);
    if (!start) return;
    setFilling(true);
    setFillMsg("");
    const done: string[] = [], failed: string[] = [];
    let b: Book = { ...start };
    // Les appels à l'IA durent : chaque sauvegarde repart du livre le plus récent et n'y applique que nos changements.
    const patch: Partial<Book> = {};
    const chapterEdits = new Map<number, string>();
    const save = () => {
      const latest = getBook(start.id) ?? b;
      b = { ...latest, ...patch, chapters: latest.chapters.map((c, i) => chapterEdits.has(i) ? { ...c, content: chapterEdits.get(i)! } : c), updatedAt: new Date().toISOString() };
      saveBook(b);
    };
    // 1. Ce que l'auteur a saisi
    const price = Number(info.price.replace(",", "."));
    if (info.authorName.trim() && info.authorName.trim() !== b.authorName) { patch.authorName = b.authorName = info.authorName.trim(); done.push("nom d'auteur"); }
    if (info.price.trim() && Number.isFinite(price) && price > 0 && price !== b.price) { patch.price = b.price = price; done.push("prix"); }
    if (info.isbn.trim() && info.isbn.trim() !== b.isbn) { patch.isbn = b.isbn = info.isbn.trim(); done.push("ISBN"); }
    save();
    // 2. Description, mots-clés, catégories KDP
    const blurbWords = (b.description || "").split(/\s+/).filter(Boolean).length;
    if (blurbWords < 80 || (b.tags?.length ?? 0) < 3 || !b.kdpCategories?.length) {
      setFillMsg("Rédaction de la description et des mots-clés…");
      try {
        const m = await callWrite<{ description: string; keywords: string[]; categories: string[] }>({
          action: "quality_fill", title: b.title, category: b.category,
          chaptersPreview: b.chapters.slice(0, 4).map(c => `${c.title}\n${c.content.slice(0, 1200)}`).join("\n\n"),
        });
        if (blurbWords < 80) { patch.description = b.description = m.description; done.push("description de vente"); }
        if ((b.tags?.length ?? 0) < 3 && m.keywords.length) { patch.tags = b.tags = [...new Set([...(b.tags || []), ...m.keywords])].slice(0, 7); done.push("mots-clés"); }
        if (!b.kdpCategories?.length && m.categories.length) { patch.kdpCategories = b.kdpCategories = m.categories; done.push("catégories KDP"); }
        save();
      } catch (e) { failed.push(`métadonnées (${errorMessage(e)})`); }
    }
    // 3. Page de copyright (il faut le nom d'auteur)
    if (!(b.frontMatter || []).some(f => /copyright|droits|©/i.test(`${f.title} ${f.content}`))) {
      if (b.authorName?.trim()) { patch.frontMatter = b.frontMatter = [copyrightPage(b.authorName.trim()), ...(b.frontMatter || [])]; save(); done.push("page de copyright"); }
      else failed.push("page de copyright (nom d'auteur manquant)");
    }
    // 4. Contenu signalé par l'analyse IA : introduction, conclusion, orthographe
    const fixFor = (id: string) => aiResults.find(r => r.id === id && !r.pass);
    const jobs: { idx: number; fixes: string[]; label: string; style?: boolean }[] = [];
    const intro = fixFor("c2"), outro = fixFor("c3"), spelling = fixFor("c4");
    if (intro) jobs.push({ idx: 0, fixes: [`Rends le début plus captivant dès les premières lignes. ${intro.fix || intro.note}`], label: "introduction", style: true });
    if (outro) jobs.push({ idx: b.chapters.length - 1, fixes: [`Termine par une conclusion claire et un appel à l'action adapté au livre. ${outro.fix || outro.note}`], label: "conclusion", style: true });
    if (spelling) b.chapters.forEach((_, idx) => jobs.push({ idx, fixes: ["Corrige uniquement les fautes d'orthographe, de grammaire, d'accord et de ponctuation, sans rien réécrire d'autre."], label: `orthographe ch. ${idx + 1}` }));
    for (const [k, job] of jobs.entries()) {
      const ch = b.chapters[job.idx];
      if (!ch?.content.trim()) continue;
      setFillMsg(`Correction : ${job.label} (${k + 1}/${jobs.length})…`);
      try {
        const r = await callWrite<{ content: string; changed: boolean }>({ action: "apply_fixes", mode: job.style ? "style" : undefined, bookTitle: b.title, chapterTitle: ch.title, content: ch.content, fixes: job.fixes });
        if (!r.changed) continue;
        saveChapterVersion(b.id, job.idx, ch.content, `Avant contrôle qualité (${job.label})`);
        chapterEdits.set(job.idx, r.content);
        save();
        done.push(job.label);
      } catch (e) { failed.push(`${job.label} (${errorMessage(e)})`); }
    }
    setFilling(false);
    setFillOpen(false);
    const manual = aiResults.filter(r => !r.pass && ["c1", "cv1", "cv2", "l2"].includes(r.id)).map(r => INITIAL_CHECKLIST.find(i => i.id === r.id)?.label).filter(Boolean);
    setFillMsg([done.length ? `✓ Complété : ${done.join(", ")}.` : "Rien à compléter automatiquement.",
      failed.length ? `Échec : ${failed.join(" ; ")}.` : "",
      manual.length ? `À faire par toi : ${manual.join(", ")}.` : ""].filter(Boolean).join(" "));
    void runChecklistAi(b); // nouvelle vérification après remplissage
  };

  const runGenreCheck = async () => {
    if (!book) return;
    const run = ++genreRun.current;
    setLoadingGenre(true);
    setError("");
    try {
      const data = await callWrite<GenreResult>({
        action: "genre_check",
        bookTitle: book.title,
        category: book.category,
        chaptersContent: getBookContent(book),
      });
      if (run !== genreRun.current) return;
      if (data.elements) setGenreResult(data);
      else setError("L'IA n'a pas renvoyé d'analyse du genre, réessaie.");
    } catch (e) { if (run === genreRun.current) setError(errorMessage(e)); }
    if (run === genreRun.current) setLoadingGenre(false);
  };

  // En mode IA, le point affiché est le résultat IA : c'est lui qu'on bascule (avant : le clic ne changeait rien à l'écran).
  const toggle = (id: string) => {
    const r = aiMode ? aiResults.find(x => x.id === id) : undefined;
    const done = r ? !r.pass : !items.find(i => i.id === id)?.done;
    if (r) setAiResults(prev => prev.map(x => x.id === id ? { ...x, pass: done } : x));
    applyItems(items.map(i => i.id === id ? { ...i, done } : i));
  };
  const toggleFix = (id: string) => setExpandedFixes(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleGenreItem = (i: number) => setExpandedGenreItems(prev => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  const getAiResult = (id: string) => aiResults.find(r => r.id === id);

  const effectiveDone = aiMode
    ? items.filter(i => getAiResult(i.id)?.pass ?? i.done).length
    : items.filter(i => i.done).length;
  const total = items.length;
  const aiAnalyzed = aiResults.length > 0;
  const criticalFailed = aiMode && aiAnalyzed
    ? items.filter(i => i.critical).filter(i => { const r = getAiResult(i.id); return r ? !r.pass : false; }).length
    : items.filter(i => i.critical && !i.done).length;
  const pct = total > 0 ? Math.round((effectiveDone / total) * 100) : 0;
  const criticalTotal = items.filter(i => i.critical).length;
  const ready = criticalFailed === 0 && effectiveDone > 0;
  const categories = [...new Set(items.map(i => i.category))];

  const failedItems = aiMode && aiAnalyzed
    ? items.filter(i => { const r = getAiResult(i.id); return r ? !r.pass : false; })
    : [];

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">Contrôle Qualité</h1>
        <p className="text-white/50">Analyse IA automatique + checklist complète avant publication</p>
      </div>

      {/* Book selector + AI buttons */}
      <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-5 mb-6">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-48">
            <label htmlFor="qc-book" className="text-white/60 text-xs mb-1.5 block">Livre à analyser</label>
            <select id="qc-book" value={selectedId} onChange={e => chooseBook(e.target.value)}
              className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none">
              <option value="">Choisir un livre...</option>
              {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
          </div>

          {book && (
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => runChecklistAi()} disabled={loadingChecklist}
                className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-all">
                {loadingChecklist ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {loadingChecklist ? "Analyse en cours..." : "Relancer la vérification"}
              </button>
              <button onClick={() => setFillOpen(o => !o)} disabled={loadingChecklist || filling || !aiResults.some(r => !r.pass)}
                className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-300 rounded-xl text-sm transition-colors">
                {filling ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}
                {filling ? "Complétion…" : "Compléter ce qui manque"}
              </button>
              <button onClick={runGenreCheck} disabled={loadingGenre}
                className="flex items-center gap-2 px-4 py-2.5 bg-blue-500/20 border border-blue-500/30 hover:bg-blue-500/30 disabled:opacity-50 text-blue-300 rounded-xl text-sm transition-colors">
                {loadingGenre ? <Loader2 size={14} className="animate-spin" /> : <BookOpen size={14} />}
                {loadingGenre ? "Vérification..." : "Vérifier conformité genre"}
              </button>
            </div>
          )}
          {error && <p className="text-red-300 text-sm mt-2">{error}</p>}

          {!book && (
            <p className="text-white/30 text-xs italic">Sélectionne un livre pour activer l&apos;analyse IA</p>
          )}
        </div>

        {book && fillOpen && (
          <div className="mt-4 p-4 bg-emerald-500/5 border border-emerald-500/20 rounded-xl space-y-3">
            <p className="text-white/70 text-sm">L&apos;IA rédige la description, les mots-clés, les catégories et la page de copyright, et corrige l&apos;introduction, la conclusion et l&apos;orthographe si l&apos;analyse les a signalées (version précédente gardée). Il me faut seulement :</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(["authorName", "price", "isbn"] as QcAsk[]).map(k => (
                <label key={k} className="text-xs text-white/50">
                  {ASK_LABELS[k]}{missingInfo(book).includes(k) && k !== "isbn" ? " *" : ""}
                  <input value={info[k]} onChange={e => setInfo(prev => ({ ...prev, [k]: e.target.value }))} inputMode={k === "price" ? "decimal" : undefined}
                    className="mt-1 w-full bg-[#111] border border-white/10 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-emerald-500/50" />
                </label>
              ))}
            </div>
            {aiResults.some(r => !r.pass && ["cv1", "cv2"].includes(r.id)) && (
              <p className="text-amber-300/80 text-xs">La couverture se fait dans la page <a href="/cover" className="underline">Couverture</a> : je ne peux pas la changer d&apos;ici.</p>
            )}
            <button onClick={fillMissing} disabled={filling}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
              {filling ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Lancer la complétion
            </button>
          </div>
        )}
        {fillMsg && <p role="status" className={`mt-3 text-sm ${fillMsg.startsWith("✓") ? "text-emerald-300" : "text-white/60"}`}>{fillMsg}</p>}

        {book && (
          <div className="mt-3 p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl">
            <p className="text-purple-300 text-xs font-medium">{book.title}</p>
            <p className="text-white/40 text-xs">{book.category} · {book.pages} pages · {book.chapters.length} chapitres · {book.authorName}</p>
          </div>
        )}
      </div>

      {/* Stats bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4 mb-6">
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-5 col-span-2">
          <div className="flex items-center justify-between mb-3">
            <span className="text-white/60 text-sm">{aiMode && aiAnalyzed ? "Score IA" : "Progression manuelle"}</span>
            <span className="text-white font-bold text-2xl">{pct}%</span>
          </div>
          <div className="w-full bg-white/5 rounded-full h-3">
            <div className={`h-3 rounded-full transition-all duration-500 ${pct >= 80 ? "bg-gradient-to-r from-emerald-500 to-green-400" : pct >= 50 ? "bg-gradient-to-r from-orange-500 to-yellow-400" : "bg-gradient-to-r from-red-500 to-orange-400"}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="flex justify-between mt-2 text-xs text-white/40">
            <span>{effectiveDone}/{total} points validés</span>
            <span>{criticalFailed > 0 ? `${criticalFailed} point${criticalFailed > 1 ? "s" : ""} critique${criticalFailed > 1 ? "s" : ""} en échec` : `${criticalTotal} points critiques OK`}</span>
          </div>
        </div>

        <div className={`bg-white/[0.04] border rounded-2xl p-5 flex flex-col items-center justify-center text-center ${ready ? "border-emerald-500/30" : "border-orange-500/30"}`}>
          {ready ? (
            <><CheckCircle size={28} className="text-emerald-400 mb-2" /><p className="text-emerald-300 font-semibold text-sm">Prêt à publier !</p></>
          ) : (
            <><AlertCircle size={28} className="text-orange-400 mb-2" /><p className="text-orange-300 font-semibold text-sm">{criticalFailed > 0 ? `${criticalFailed} critique${criticalFailed > 1 ? "s" : ""} manquant${criticalFailed > 1 ? "s" : ""}` : "Points à compléter"}</p></>
          )}
        </div>
      </div>

      {/* Manual toggle controls (when no AI) */}
      {!aiMode && (
        <div className="flex gap-3 mb-6">
          <button onClick={() => applyItems(items.map(i => ({ ...i, done: true })))}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl text-sm hover:bg-emerald-500/30 transition-colors">
            <CheckCircle size={14} /> Tout cocher
          </button>
          <button onClick={() => applyItems(INITIAL_CHECKLIST)}
            className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 text-white/60 rounded-xl text-sm hover:bg-white/10 transition-colors">
            Réinitialiser
          </button>
          {ready && (
            <a href={selectedId ? `/publish?bookId=${selectedId}` : "/publish"} className="flex items-center gap-2 px-5 py-2 bg-gradient-to-r from-purple-500 to-pink-500 text-white rounded-xl text-sm font-medium ml-auto">
              <Sparkles size={14} /> Publier maintenant <ChevronRight size={14} />
            </a>
          )}
        </div>
      )}

      {/* AI mode toggle hint */}
      {aiMode && aiAnalyzed && (
        <div className="flex items-center gap-3 mb-6">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-purple-500/15 border border-purple-500/25 rounded-xl text-xs text-purple-300">
            <Sparkles size={11} /> Résultats IA — clique sur un point pour le basculer manuellement
          </div>
          <button onClick={() => { setAiMode(false); setAiResults([]); }}
            className="text-white/30 hover:text-white text-xs transition-colors">
            Revenir en mode manuel
          </button>
          {ready && (
            <a href={`/publish?bookId=${selectedId}`} className="flex items-center gap-2 px-5 py-2 bg-gradient-to-r from-purple-500 to-pink-500 text-white rounded-xl text-sm font-medium ml-auto">
              <Sparkles size={14} /> Publier maintenant <ChevronRight size={14} />
            </a>
          )}
        </div>
      )}

      {/* Checklist by category */}
      <div className="space-y-5 mb-8">
        {categories.map(cat => (
          <div key={cat} className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-5">
            <h3 className={`font-semibold mb-4 flex items-center gap-2 ${CATEGORY_COLORS[cat]}`}>
              <CheckSquare size={16} />
              {cat}
              <span className="text-white/30 text-sm font-normal ml-1">
                ({items.filter(i => i.category === cat && (aiMode && aiAnalyzed ? (getAiResult(i.id)?.pass ?? i.done) : i.done)).length}/{items.filter(i => i.category === cat).length})
              </span>
            </h3>
            <div className="space-y-2">
              {items.filter(i => i.category === cat).map(item => {
                const aiR = getAiResult(item.id);
                const isDone = aiMode && aiAnalyzed ? (aiR?.pass ?? item.done) : item.done;
                const isFail = aiMode && aiAnalyzed && aiR && !aiR.pass;
                const showFix = expandedFixes.has(item.id);

                return (
                  <div key={item.id} className={`rounded-xl border text-left transition-all ${isDone ? "border-emerald-500/20 bg-emerald-500/5" : isFail ? "border-red-500/20 bg-red-500/5" : "border-white/[0.06]"}`}>
                    {/* Deux boutons côte à côte : un bouton dans un bouton est invalide et casse le clavier et les lecteurs d'écran. */}
                    <div className="flex items-start">
                    <button onClick={() => toggle(item.id)} aria-pressed={isDone} className="flex-1 flex items-start gap-3 p-3 text-left">
                      <div className="mt-0.5 shrink-0">
                        {isDone ? <CheckCircle size={16} className="text-emerald-400" /> : isFail ? <XCircle size={16} className="text-red-400" /> : <Circle size={16} className="text-white/20" />}
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-sm font-medium ${isDone ? "text-white/50 line-through" : isFail ? "text-red-300" : "text-white"}`}>
                            {item.label}
                          </span>
                          {item.critical && !isDone && <span className="text-xs px-1.5 py-0.5 bg-red-500/20 text-red-300 rounded-full border border-red-500/30">Critique</span>}
                          {aiMode && aiAnalyzed && aiR && (
                            <span className={`text-xs px-1.5 py-0.5 rounded-full border ${aiR.pass ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/25" : "bg-red-500/15 text-red-300 border-red-500/25"}`}>
                              {aiR.pass ? "✓ IA: OK" : "✗ IA: Échec"}
                            </span>
                          )}
                        </div>
                        {aiMode && aiAnalyzed && aiR ? (
                          <p className={`text-xs mt-0.5 ${aiR.pass ? "text-white/40" : "text-red-300/70"}`}>{aiR.note}</p>
                        ) : (
                          <p className="text-white/30 text-xs mt-0.5">{item.desc}</p>
                        )}
                      </div>
                    </button>
                      {isFail && aiR?.fix && (
                        <button onClick={() => toggleFix(item.id)} aria-expanded={showFix}
                          className="shrink-0 m-3 flex items-center gap-1 text-xs text-amber-400/70 hover:text-amber-300 transition-colors px-2 py-1 bg-amber-500/10 border border-amber-500/20 rounded-lg">
                          <Wrench size={11} /> {showFix ? "Masquer" : "Comment corriger"}
                          {showFix ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                        </button>
                      )}
                    </div>
                    {isFail && aiR?.fix && showFix && (
                      <div className="px-3 pb-3 ml-7">
                        <div className="p-3 bg-amber-500/8 border border-amber-500/15 rounded-lg">
                          <p className="text-amber-200/80 text-xs leading-relaxed"><ArrowRight size={10} className="inline mr-1 text-amber-400" />{aiR.fix}</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Action Plan (AI failures only) */}
      {aiMode && aiAnalyzed && failedItems.length > 0 && (
        <div className="bg-red-500/5 border border-red-500/15 rounded-2xl p-6 mb-8">
          <h2 className="text-white font-semibold mb-4 flex items-center gap-2">
            <AlertCircle size={18} className="text-red-400" />
            Plan d&apos;action — {failedItems.length} point{failedItems.length > 1 ? "s" : ""} à corriger
          </h2>
          <div className="space-y-3">
            {[...failedItems].sort((a, b) => (b.critical ? 1 : 0) - (a.critical ? 1 : 0)).map(item => {
              const aiR = getAiResult(item.id);
              return (
                <div key={item.id} className="flex gap-3 p-3 bg-white/[0.03] rounded-xl border border-white/[0.05]">
                  <div className="shrink-0 mt-0.5">
                    {item.critical ? <AlertCircle size={15} className="text-red-400" /> : <Circle size={15} className="text-orange-400" />}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-white text-sm font-medium">{item.label}</span>
                      {item.critical && <span className="text-xs px-1.5 py-0.5 bg-red-500/20 text-red-300 rounded-full border border-red-500/30">Critique</span>}
                      <span className="text-white/30 text-xs">{CATEGORY_COLORS[item.category] ? item.category : ""}</span>
                    </div>
                    {aiR?.note && <p className="text-red-300/70 text-xs mb-1">{aiR.note}</p>}
                    {aiR?.fix && (
                      <p className="text-amber-200/70 text-xs"><ArrowRight size={10} className="inline mr-1 text-amber-400" />{aiR.fix}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Genre Compliance Panel */}
      {genreResult && (
        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-white font-semibold flex items-center gap-2">
              <BookOpen size={18} className="text-blue-400" />
              Conformité Genre — {genreResult.genre}
            </h2>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-2xl font-bold text-white">{genreResult.score}<span className="text-white/40 text-base">/100</span></div>
              </div>
              <div className="relative w-14 h-14">
                <svg viewBox="0 0 36 36" className="w-14 h-14 -rotate-90">
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="3" />
                  <circle cx="18" cy="18" r="15.9" fill="none"
                    stroke={genreResult.score >= 75 ? "#10b981" : genreResult.score >= 50 ? "#f59e0b" : "#ef4444"}
                    strokeWidth="3" strokeDasharray={`${genreResult.score} 100`} strokeLinecap="round" />
                </svg>
              </div>
            </div>
          </div>

          <div className={`p-3 rounded-xl mb-5 text-sm border ${genreResult.score >= 75 ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-300" : genreResult.score >= 50 ? "bg-amber-500/10 border-amber-500/20 text-amber-300" : "bg-red-500/10 border-red-500/20 text-red-300"}`}>
            {genreResult.verdict}
          </div>

          {/* Score bar */}
          <div className="w-full bg-white/5 rounded-full h-2 mb-5">
            <div className={`h-2 rounded-full transition-all duration-700 ${genreResult.score >= 75 ? "bg-gradient-to-r from-emerald-500 to-green-400" : genreResult.score >= 50 ? "bg-gradient-to-r from-amber-500 to-yellow-400" : "bg-gradient-to-r from-red-500 to-orange-400"}`}
              style={{ width: `${genreResult.score}%` }} />
          </div>

          {/* Elements grid */}
          <div className="space-y-2">
            {genreResult.elements.map((el, i) => (
              <div key={i} className={`rounded-xl border transition-all ${el.present ? "border-emerald-500/15 bg-emerald-500/5" : el.importance === "obligatoire" ? "border-red-500/20 bg-red-500/5" : "border-orange-500/15 bg-orange-500/5"}`}>
                <button onClick={() => toggleGenreItem(i)} className="w-full flex items-center gap-3 p-3 text-left">
                  <div className="shrink-0">
                    {el.present ? <CheckCircle size={15} className="text-emerald-400" /> : <XCircle size={15} className={el.importance === "obligatoire" ? "text-red-400" : "text-orange-400"} />}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm font-medium ${el.present ? "text-white/60" : el.importance === "obligatoire" ? "text-red-300" : "text-orange-300"}`}>
                        {el.name}
                      </span>
                      <span className={`text-xs px-1.5 py-0.5 rounded-full border ${el.importance === "obligatoire" ? "bg-red-500/15 text-red-300 border-red-500/25" : "bg-amber-500/15 text-amber-300 border-amber-500/25"}`}>
                        {el.importance}
                      </span>
                      {el.present && <span className="text-xs text-emerald-400/60">Présent</span>}
                    </div>
                    <p className="text-white/35 text-xs mt-0.5 line-clamp-1">{el.note}</p>
                  </div>
                  {(!el.present && el.fix) && (
                    <div className="shrink-0">
                      {expandedGenreItems.has(i) ? <ChevronUp size={13} className="text-white/30" /> : <ChevronDown size={13} className="text-white/30" />}
                    </div>
                  )}
                </button>
                {expandedGenreItems.has(i) && !el.present && el.fix && (
                  <div className="px-3 pb-3 ml-6">
                    <div className="p-3 bg-amber-500/8 border border-amber-500/15 rounded-lg">
                      <p className="text-xs text-white/50 mb-1 font-medium">Comment corriger :</p>
                      <p className="text-amber-200/80 text-xs leading-relaxed">{el.fix}</p>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Genre failures summary */}
          {genreResult.elements.filter(e => !e.present && e.importance === "obligatoire").length > 0 && (
            <div className="mt-5 p-4 bg-red-500/8 border border-red-500/15 rounded-xl">
              <p className="text-red-300 text-sm font-medium mb-2">
                {genreResult.elements.filter(e => !e.present && e.importance === "obligatoire").length} élément{genreResult.elements.filter(e => !e.present && e.importance === "obligatoire").length > 1 ? "s" : ""} obligatoire{genreResult.elements.filter(e => !e.present && e.importance === "obligatoire").length > 1 ? "s" : ""} manquant{genreResult.elements.filter(e => !e.present && e.importance === "obligatoire").length > 1 ? "s" : ""}
              </p>
              {genreResult.elements.filter(e => !e.present && e.importance === "obligatoire").map((el, i) => (
                <div key={i} className="flex items-start gap-2 mb-1">
                  <ArrowRight size={11} className="shrink-0 mt-1 text-red-400" />
                  <div>
                    <span className="text-red-300/80 text-xs font-medium">{el.name} : </span>
                    <span className="text-red-300/50 text-xs">{el.fix}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Genre loading placeholder */}
      {loadingGenre && (
        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-10 text-center">
          <Loader2 size={32} className="text-blue-400 animate-spin mx-auto mb-3" />
          <p className="text-white/50 text-sm">Analyse de conformité genre en cours...</p>
          <p className="text-white/25 text-xs mt-1">L&apos;IA vérifie chaque élément attendu pour ce genre</p>
        </div>
      )}
    </div>
  );
}

