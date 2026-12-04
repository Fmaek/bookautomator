"use client";
import { useState, useEffect, useRef, use } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, BookOpen, Edit3, Save, CheckCircle,
  ChevronLeft, ChevronRight, Maximize2, Minimize2,
  Image as ImageIcon, Send, Loader2, FileDown, Download, Mic,
  X, Headphones, ShieldCheck, CopyCheck, Undo2, UserPen, Info, Plus, Trash2, ChevronUp, ChevronDown, ListOrdered,
} from "lucide-react";
import {
  getBook, saveBook, saveChapterVersion, saveBookSnapshot, popBookSnapshot, getBookSnapshots, remapChapterVersions, type Book,
} from "@/lib/books";
import { generateEpub, downloadEpub } from "@/lib/epub";
import { getBookIllustrations, remapIllustrations } from "@/lib/illustrations";
import { renameInBook, type RenameRule } from "@/lib/rename";
import { useBrowserVoices, useReadAloud, splitParagraphs } from "@/lib/useReadAloud";
import ReadAloudBar from "@/components/ReadAloudBar";
import RenameDialog from "./RenameDialog";
import BookInfoDialog, { type BookInfo } from "./BookInfoDialog";

/** Langue de lecture : celle du livre si elle ressemble à un code (fr, fr-FR), sinon français. */
const readingLang = (l?: string) => (l && /^[a-z]{2}(-[A-Z]{2})?$/.test(l) ? (l.includes("-") ? l : `${l}-${l.toUpperCase()}`) : "fr-FR");

export default function ReadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [book, setBook] = useState<Book | null>(null);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [fontSize, setFontSize] = useState(17);
  const [fullscreen, setFullscreen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [epubLoading, setEpubLoading] = useState(false);
  const [watermark, setWatermark] = useState("");
  const [showWatermark, setShowWatermark] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [notice, setNotice] = useState("");
  const [organize, setOrganize] = useState(false);
  const [showRename, setShowRename] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showListen, setShowListen] = useState(false);
  const [undoLabel, setUndoLabel] = useState("");
  const voices = useBrowserVoices();
  const reader = useReadAloud(voices);

  useEffect(() => {
    const b = getBook(id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture initiale après montage (localStorage, URL ou serveur local, absents au rendu serveur)
    setBook(b);
    if (b?.chapters?.[0]) setEditContent(b.chapters[0].content);
    setUndoLabel(getBookSnapshots(id)[0]?.label || "");
    // Lien « Modifier » de la bibliothèque : /read/<id>?edit=1
    if (new URLSearchParams(window.location.search).get("edit") === "1") setOrganize(true);
  }, [id]);

  useEffect(() => {
    if (book?.chapters?.[chapterIdx]) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronise le formulaire quand l'élément choisi change
      setEditContent(book.chapters[chapterIdx].content);
      setEditTitle(book.chapters[chapterIdx].title);
    }
  }, [chapterIdx, book]);

  // Changer de chapitre ou passer en édition arrête la lecture à voix haute.
  const stopReading = reader.stop;
  const chainingRef = useRef(false); // fin de chapitre qui enchaîne sur le suivant : la lecture ne doit pas s'arrêter
  useEffect(() => {
    if (chainingRef.current) { chainingRef.current = false; return; }
    stopReading();
  }, [chapterIdx, editMode, stopReading]);

  // Le paragraphe lu reste visible.
  useEffect(() => {
    if (reader.index >= 0) document.querySelector(`[data-para="${reader.index}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [reader.index]);

  const chapter = book?.chapters?.[chapterIdx];
  const paragraphs = chapter ? splitParagraphs(chapter.content) : [];

  /** Sauvegarde du livre ; message clair si le stockage est plein ou illisible. */
  const persist = (next: Book): boolean => {
    try {
      saveBook(next);
      setBook(next);
      return true;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Sauvegarde impossible");
      return false;
    }
  };

  /** Ancienne version d'un chapitre → historique (visible dans le Studio). */
  const keepVersion = (bookId: string, idx: number, content: string, label: string) => {
    try { saveChapterVersion(bookId, idx, content, label); }
    catch { setNotice("Stockage plein : l'ancienne version n'a pas pu être gardée dans l'historique."); }
  };

  const snapshot = (current: Book, label: string, order?: (number | null)[]) => {
    if (!saveBookSnapshot(current, label, order)) setNotice("Stockage plein : cette modification ne pourra pas être annulée.");
    setUndoLabel(getBookSnapshots(current.id)[0]?.label || "");
  };

  const saveChapter = () => {
    if (!book || !chapter) return;
    const title = editTitle.trim() || chapter.title;
    if (editContent !== chapter.content) keepVersion(book.id, chapterIdx, chapter.content, "Avant modification manuelle");
    if (title !== chapter.title) snapshot(book, `Avant renommage du chapitre ${chapterIdx + 1}`);
    const updated: Book = {
      ...book,
      chapters: book.chapters.map((c, i) => i === chapterIdx ? { ...c, title, content: editContent } : c),
      updatedAt: new Date().toISOString(),
    };
    if (!persist(updated)) return;
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    setEditMode(false);
  };

  const indexes = (n: number) => Array.from({ length: n }, (_, i) => i);

  /**
   * Ajout / suppression / réordonnancement : `order[nouvelIndex] = ancienIndex` (null = nouveau chapitre).
   * L'historique et les illustrations (indexés par numéro de chapitre) suivent leur chapitre.
   */
  const restructure = async (order: (number | null)[], label: string, focus: number): Promise<boolean> => {
    if (!book) return false;
    const chapters = order.map(k => (k === null ? { title: `Chapitre ${order.length}`, content: "" } : book.chapters[k]));
    snapshot(book, label, order);
    if (!persist({ ...book, chapters, updatedAt: new Date().toISOString() })) return false;
    setEditMode(false);
    remapChapterVersions(book.id, order, book.chapters.length);
    setChapterIdx(Math.max(0, Math.min(focus, chapters.length - 1)));
    await remapIllustrations(book.id, order, book.chapters.length);
    return true;
  };

  const moveChapter = (i: number, d: -1 | 1) => {
    if (!book || i + d < 0 || i + d >= book.chapters.length) return;
    const order: (number | null)[] = indexes(book.chapters.length);
    [order[i], order[i + d]] = [order[i + d], order[i]];
    restructure(order, `Avant déplacement du chapitre ${i + 1}`, i + d);
  };

  const deleteChapter = (i: number) => {
    if (!book) return;
    const c = book.chapters[i];
    if (!window.confirm(`Supprimer le chapitre ${i + 1} « ${c.title} » ?\nLe texte pourra être rétabli avec « Annuler », mais son illustration et son historique seront effacés.`)) return;
    restructure(indexes(book.chapters.length).filter(k => k !== i), `Avant suppression du chapitre ${i + 1}`, i);
  };

  const addChapter = async () => {
    if (!book) return;
    const n = book.chapters.length;
    if (await restructure([...indexes(n), null], "Avant ajout d'un chapitre", n)) setEditMode(true);
  };

  const undo = async () => {
    if (!book) return;
    const snap = popBookSnapshot(book.id);
    setUndoLabel(getBookSnapshots(book.id)[0]?.label || "");
    if (!snap) return;
    const currentCount = book.chapters.length;
    if (!persist({ ...snap.book, updatedAt: new Date().toISOString() })) {
      saveBookSnapshot(snap.book, snap.label, snap.order); // on ne perd pas l'instantané
      setUndoLabel(snap.label);
      return;
    }
    setEditMode(false);
    setChapterIdx(i => Math.min(i, Math.max(0, snap.book.chapters.length - 1)));
    setNotice(`✓ Annulé : ${snap.label.replace(/^Avant /, "")}`);
    if (snap.order) {
      const order = snap.order;
      const inverse = indexes(snap.book.chapters.length).map(j => { const k = order.indexOf(j); return k >= 0 ? k : null; });
      remapChapterVersions(book.id, inverse, currentCount);
      await remapIllustrations(book.id, inverse, currentCount);
    }
  };

  const applyRename = (rules: RenameRule[]) => {
    if (!book) return;
    const label = `Avant renommage ${rules[0].from.trim()} → ${rules[0].to.trim()}`;
    const { book: renamed, changedChapters, changedFront } = renameInBook(book, rules);
    snapshot(book, label);
    changedChapters.forEach(i => keepVersion(book.id, i, book.chapters[i].content, label));
    if (!persist({ ...renamed, updatedAt: new Date().toISOString() })) return;
    setEditMode(false);
    setShowRename(false);
    setNotice(`✓ « ${rules[0].from.trim()} » renommé : ${changedChapters.length} chapitre(s), ${changedFront.length} page(s) liminaire(s) modifiés.`);
  };

  const saveInfo = (info: BookInfo) => {
    if (!book) return;
    snapshot(book, "Avant modification des infos du livre");
    if (persist({ ...book, ...info, updatedAt: new Date().toISOString() })) setShowInfo(false);
  };

  const handleEpub = async () => {
    if (!book) return;
    setEpubLoading(true);
    try {
      const images = await getBookIllustrations(book.id, book.chapters.length);
      const blob = await generateEpub(book, watermark || undefined, images);
      downloadEpub(blob, book.title);
    } catch (e) { setNotice(`Export EPUB impossible : ${e instanceof Error ? e.message : "erreur inconnue"}`); }
    setEpubLoading(false);
    setShowWatermark(false);
  };

  // Le podcast se fait sur la page Podcast (un seul outil), déjà positionnée sur ce livre et ce chapitre.
  const openPodcast = () => {
    reader.stop();
    router.push(`/podcast?bookId=${encodeURIComponent(id)}&chapter=${chapterIdx}`);
  };

  // Même découpage que la lecture à voix haute : l'index du paragraphe lu correspond à l'affichage.
  const renderContent = () => {
    return paragraphs.map((t, i) => {
      const lit = showListen && reader.index === i ? " bg-purple-500/15 rounded-lg ring-1 ring-purple-400/30 -mx-2 px-2" : "";
      if (t.startsWith("## ")) return <h2 key={i} data-para={i} className={`text-xl font-bold text-white/90 mt-8 mb-3 border-b border-white/10 pb-2${lit}`}>{t.slice(3)}</h2>;
      if (t.startsWith("### ")) return <h3 key={i} data-para={i} className={`text-lg font-semibold text-white/80 mt-6 mb-2${lit}`}>{t.slice(4)}</h3>;
      const clean = t.replace(/^[-*]\s+/gm, "").replace(/^\d+\.\s+/gm, "");
      // Rendu React (texte échappé) : un livre importé ou une sortie d'IA ne peut plus injecter de HTML.
      const parts = clean.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g).filter(Boolean).map((part, j) =>
        part.startsWith("**") ? <strong key={j}>{part.slice(2, -2)}</strong>
          : part.startsWith("*") && part.endsWith("*") && part.length > 2 ? <em key={j}>{part.slice(1, -1)}</em>
          : part);
      return <p key={i} data-para={i} className={`text-white/75 leading-relaxed mb-4 transition-colors${lit}`}>{parts}</p>;
    });
  };

  if (!book) return (
    <div className="flex items-center justify-center h-screen">
      <div className="text-center">
        <BookOpen size={40} className="text-white/20 mx-auto mb-3" />
        <p className="text-white/40">Livre introuvable</p>
        <button onClick={() => router.push("/library")} className="mt-4 text-purple-400 text-sm">← Bibliothèque</button>
      </div>
    </div>
  );

  return (
    <div className={`flex h-screen bg-[#0d0d0f] ${fullscreen ? "fixed inset-0 z-50" : ""}`}>
      {/* Chapter sidebar */}
      {sidebarOpen && (
        <div className="w-64 h-full flex flex-col border-r border-white/5 bg-white/[0.02] shrink-0">
          <div className="p-4 border-b border-white/5">
            <button onClick={() => router.push("/library")} className="flex items-center gap-2 text-white/40 hover:text-white text-sm transition-colors mb-3">
              <ArrowLeft size={14} /> Bibliothèque
            </button>
            <h2 className="text-white font-semibold text-sm leading-snug">{book.title}</h2>
            {book.authorName && <p className="text-white/40 text-xs mt-0.5">{book.authorName}</p>}
            <p className="text-white/30 text-xs mt-1">{book.chapters.length} chapitres · {book.pages} pages</p>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {book.chapters.map((ch, i) => (
              <div key={i} className="flex items-center gap-0.5 mb-0.5">
                <button onClick={() => { setChapterIdx(i); setEditMode(false); }}
                  className={`flex-1 min-w-0 text-left px-3 py-2.5 rounded-xl text-sm transition-all ${chapterIdx === i ? "bg-purple-500/20 text-purple-300 border border-purple-500/30" : "text-white/40 hover:text-white hover:bg-white/5"}`}>
                  <span className="text-white/25 text-xs mr-2">{i + 1}.</span>
                  {ch.title}
                </button>
                {organize && (
                  <div className="flex flex-col shrink-0">
                    <button onClick={() => moveChapter(i, -1)} disabled={i === 0} aria-label={`Monter le chapitre ${i + 1}`} className="p-0.5 hover:bg-white/10 rounded disabled:opacity-20"><ChevronUp size={12} className="text-white/50" /></button>
                    <button onClick={() => moveChapter(i, 1)} disabled={i === book.chapters.length - 1} aria-label={`Descendre le chapitre ${i + 1}`} className="p-0.5 hover:bg-white/10 rounded disabled:opacity-20"><ChevronDown size={12} className="text-white/50" /></button>
                  </div>
                )}
                {organize && (
                  <button onClick={() => deleteChapter(i)} aria-label={`Supprimer le chapitre ${i + 1}`} className="p-1 hover:bg-red-500/20 rounded shrink-0"><Trash2 size={12} className="text-red-300/60" /></button>
                )}
              </div>
            ))}
            {organize && (
              <button onClick={addChapter} className="w-full flex items-center gap-2 px-3 py-2 mt-1 border border-dashed border-white/15 hover:border-purple-500/40 text-white/50 hover:text-white rounded-xl text-xs">
                <Plus size={12} /> Ajouter un chapitre
              </button>
            )}
          </div>
          {/* Actions */}
          <div className="p-3 border-t border-white/5 space-y-2">
            {/* Modifier l'œuvre */}
            <div className="grid grid-cols-3 gap-1">
              <button onClick={() => setOrganize(o => !o)} aria-pressed={organize} title="Ajouter, supprimer, réordonner les chapitres"
                className={`flex flex-col items-center gap-1 px-1 py-2 rounded-xl text-[11px] transition-colors ${organize ? "bg-purple-500/25 text-purple-200" : "bg-white/5 hover:bg-white/10 text-white/50"}`}>
                <ListOrdered size={13} /> Chapitres
              </button>
              <button onClick={() => setShowInfo(true)} title="Titre, auteur, préface, personnages…"
                className="flex flex-col items-center gap-1 px-1 py-2 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-[11px] transition-colors">
                <Info size={13} /> Infos
              </button>
              <button onClick={() => setShowRename(true)} title="Renommer un personnage partout"
                className="flex flex-col items-center gap-1 px-1 py-2 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-[11px] transition-colors">
                <UserPen size={13} /> Renommer
              </button>
            </div>
            {/* Vérifications : toujours possibles sur un livre déjà créé (analyse lancée dans le Studio) */}
            <div className="grid grid-cols-2 gap-1">
              <button onClick={() => router.push(`/studio?bookId=${encodeURIComponent(id)}&check=coherence`)} title="Incohérences entre chapitres, avec correctifs à appliquer"
                className="flex items-center justify-center gap-1.5 px-1 py-2 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-[11px] transition-colors">
                <ShieldCheck size={13} /> Cohérence
              </button>
              <button onClick={() => router.push(`/studio?bookId=${encodeURIComponent(id)}&check=doublons`)} title="Répétitions et passages en double"
                className="flex items-center justify-center gap-1.5 px-1 py-2 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-[11px] transition-colors">
                <CopyCheck size={13} /> Doublons
              </button>
            </div>
            {/* Podcast button — prominent */}
            <button onClick={openPodcast}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-gradient-to-r from-pink-500/20 to-rose-500/20 hover:from-pink-500/30 hover:to-rose-500/30 border border-pink-500/25 text-pink-300 rounded-xl text-xs font-semibold transition-colors">
              <Mic size={13} /> Podcast ce chapitre
            </button>
            <button onClick={() => router.push(`/cover?title=${encodeURIComponent(book.title)}`)}
              className="w-full flex items-center gap-2 px-3 py-2 bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 rounded-xl text-xs transition-colors">
              <ImageIcon size={12} /> {book.hasCover ? "Modifier couverture" : "Créer la couverture"}
            </button>
            <button onClick={() => router.push("/publish")}
              className="w-full flex items-center gap-2 px-3 py-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 rounded-xl text-xs transition-colors">
              <Send size={12} /> Publier ce livre
            </button>
            <a href={`/book/${book.id}`} target="_blank" rel="noopener"
              className="w-full flex items-center gap-2 px-3 py-2 bg-red-500/15 hover:bg-red-500/25 text-red-300 rounded-xl text-xs transition-colors">
              <BookOpen size={12} /> Version livre (PDF)
            </a>
            <button onClick={() => setShowWatermark(true)}
              className="w-full flex items-center gap-2 px-3 py-2 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-xs transition-colors">
              <FileDown size={12} /> Export EPUB
            </button>
          </div>
        </div>
      )}

      {showRename && <RenameDialog book={book} onApply={applyRename} onClose={() => setShowRename(false)} />}
      {showInfo && (
        <BookInfoDialog
          initial={{ title: book.title, authorName: book.authorName || "", frontMatter: book.frontMatter || [] }}
          onSave={saveInfo} onClose={() => setShowInfo(false)} />
      )}

      {/* Watermark modal */}
      {showWatermark && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl p-6 w-80 space-y-4">
            <h3 className="text-white font-semibold">Export EPUB</h3>
            <div>
              <label className="text-white/50 text-xs mb-1.5 block">Watermark (optionnel)</label>
              <input value={watermark} onChange={e => setWatermark(e.target.value)}
                placeholder="Ex: Copie de révision — Marie Dupont"
                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none" />
            </div>
            <div className="flex gap-2">
              <button onClick={handleEpub} disabled={epubLoading}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-purple-500 hover:bg-purple-600 text-white rounded-xl text-sm font-medium transition-colors disabled:opacity-50">
                {epubLoading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {epubLoading ? "Génération..." : "Télécharger EPUB"}
              </button>
              <button onClick={() => setShowWatermark(false)} className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-sm">Annuler</button>
            </div>
          </div>
        </div>
      )}

      {/* Main reading area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-white/5 bg-white/[0.01] shrink-0">
          <div className="flex items-center gap-3">
            <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1.5 hover:bg-white/10 rounded-lg transition-colors">
              <BookOpen size={15} className="text-white/40" />
            </button>
            <div>
              <p className="text-white/70 text-sm font-medium">{chapter?.title}</p>
              <p className="text-white/25 text-xs">{chapterIdx + 1} / {book.chapters.length}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {undoLabel && (
              <button onClick={undo} title={`Annuler : ${undoLabel}`}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 hover:text-white rounded-lg text-xs transition-colors">
                <Undo2 size={12} /> Annuler
              </button>
            )}
            <button onClick={() => { if (showListen) reader.stop(); setShowListen(v => !v); }} aria-pressed={showListen} disabled={editMode}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-30 ${showListen ? "bg-purple-500/30 text-purple-200" : "bg-purple-500/15 hover:bg-purple-500/25 text-purple-300"}`}>
              <Headphones size={12} /> Écouter
            </button>
            {/* Podcast button in top bar */}
            <button onClick={openPodcast}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-pink-500/15 hover:bg-pink-500/25 border border-pink-500/20 text-pink-300 rounded-lg text-xs font-medium transition-colors">
              <Mic size={12} /> Podcast
            </button>
            {/* Font size */}
            <div className="flex items-center gap-1 bg-white/5 rounded-lg px-2 py-1">
              <button onClick={() => setFontSize(f => Math.max(13, f - 1))} className="text-white/40 hover:text-white text-xs px-1">A−</button>
              <span className="text-white/30 text-xs">{fontSize}</span>
              <button onClick={() => setFontSize(f => Math.min(24, f + 1))} className="text-white/40 hover:text-white text-xs px-1">A+</button>
            </div>
            {/* Edit toggle */}
            {!editMode ? (
              <button onClick={() => setEditMode(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 hover:text-white rounded-lg text-xs transition-colors">
                <Edit3 size={12} /> Modifier
              </button>
            ) : (
              <button onClick={saveChapter}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${saved ? "bg-emerald-500 text-white" : "bg-purple-500 hover:bg-purple-600 text-white"}`}>
                {saved ? <><CheckCircle size={12} /> Sauvegardé</> : <><Save size={12} /> Sauvegarder</>}
              </button>
            )}
            {editMode && (
              <button onClick={() => { setEditMode(false); setEditContent(chapter?.content || ""); setEditTitle(chapter?.title || ""); }}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-lg text-xs transition-colors">
                Annuler
              </button>
            )}
            <button onClick={() => setFullscreen(!fullscreen)} className="p-1.5 hover:bg-white/10 rounded-lg transition-colors">
              {fullscreen ? <Minimize2 size={14} className="text-white/40" /> : <Maximize2 size={14} className="text-white/40" />}
            </button>
          </div>
        </div>

        {showListen && chapter && !editMode && (
          <ReadAloudBar reader={reader} voices={voices} paragraphs={paragraphs} lang={readingLang(book.language)}
            book={book} chapter={chapter} chapterIdx={chapterIdx} onClose={() => setShowListen(false)}
            nextParagraphs={book.chapters[chapterIdx + 1] ? splitParagraphs(book.chapters[chapterIdx + 1].content) : undefined}
            onNextChapter={() => { chainingRef.current = true; setChapterIdx(i => Math.min(book.chapters.length - 1, i + 1)); }}
            onJumpToChapter={i => { chainingRef.current = true; setChapterIdx(Math.max(0, Math.min(book.chapters.length - 1, i))); }} />
        )}
        {notice && (
          <div className={`px-6 py-2 text-xs flex items-center justify-between shrink-0 ${notice.startsWith("✓") ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`} role="status">
            <span>{notice}</span>
            <button onClick={() => setNotice("")} aria-label="Fermer le message"><X size={12} /></button>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl mx-auto px-8 py-10">
            {editMode ? (
              <>
              <input value={editTitle} onChange={e => setEditTitle(e.target.value)} aria-label="Titre du chapitre"
                className="w-full mb-4 bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2.5 text-white text-lg font-semibold focus:outline-none focus:border-purple-500/50" />
              <textarea
                value={editContent}
                onChange={e => setEditContent(e.target.value)}
                className="w-full bg-white/[0.03] border border-white/10 rounded-2xl px-6 py-6 text-white/85 resize-none focus:outline-none focus:border-purple-500/50 leading-relaxed"
                style={{ fontSize, minHeight: "60vh", fontFamily: "Georgia, serif" }}
              />
              </>
            ) : (
              <div style={{ fontSize }} className="font-serif">
                {chapter && renderContent()}
                {!chapter?.content && (
                  <div className="text-center py-20">
                    <p className="text-white/20">Contenu vide — clique Modifier pour écrire</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom nav */}
        <div className="flex items-center justify-between px-6 py-3 border-t border-white/5 shrink-0">
          <button onClick={() => { setChapterIdx(i => Math.max(0, i - 1)); setEditMode(false); }}
            disabled={chapterIdx === 0}
            className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/50 disabled:opacity-30 rounded-xl text-sm transition-colors">
            <ChevronLeft size={15} /> Précédent
          </button>
          <div className="flex gap-1">
            {book.chapters.map((_, i) => (
              <button key={i} onClick={() => { setChapterIdx(i); setEditMode(false); }}
                className={`w-2 h-2 rounded-full transition-all ${chapterIdx === i ? "bg-purple-400 scale-125" : "bg-white/20 hover:bg-white/40"}`} />
            ))}
          </div>
          <button onClick={() => { setChapterIdx(i => Math.min(book.chapters.length - 1, i + 1)); setEditMode(false); }}
            disabled={chapterIdx === book.chapters.length - 1}
            className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/50 disabled:opacity-30 rounded-xl text-sm transition-colors">
            Suivant <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
