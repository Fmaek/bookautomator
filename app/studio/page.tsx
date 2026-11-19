"use client";
import React, { useState, useRef, Suspense, useCallback, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  BookOpen, Zap, Edit3, Layers, Play, Copy, FileText,
  ChevronRight, Loader2, CheckCircle, Plus, Trash2, Save,
  ArrowLeft, Sparkles, FileDown, AlignLeft, RefreshCw, Mic, X,
  History, Globe, MessageSquare, ArrowUp, ArrowDown, Target,
  BarChart3, AlertTriangle, Repeat2, Send, Newspaper, Fingerprint
} from "lucide-react";
import { saveBook, newBook, getBook, saveChapterVersion, getChapterVersions, type Book, type ChapterVersion } from "@/lib/books";
import { getSavedStyles, type SavedStyle } from "@/lib/styles";
import { FICTION_STRUCTURES, NONFICTION_STRUCTURES } from "@/lib/structures";
import { isFictionCategory, formatFor, NOVEL_GENRE_FAMILIES, POEM_FORMS } from "@/lib/genres";
import { repeatedOpenings, chapterOpening } from "@/lib/repetition";

type Mode = "auto" | "assisted" | "hybrid";

const MODES = [
  { id: "auto" as Mode, icon: Zap, label: "Mode Auto", desc: "Donne un titre → l'IA écrit tout", color: "from-purple-500 to-violet-600" },
  { id: "assisted" as Mode, icon: Edit3, label: "Mode Assisté", desc: "Tu écris, l'IA améliore et continue", color: "from-pink-500 to-rose-600" },
  { id: "hybrid" as Mode, icon: Layers, label: "Mode Hybride", desc: "Brief → Plan → Chapitres → Export", color: "from-cyan-500 to-blue-600" },
];

const CATEGORIES = [
  "Business & Entrepreneuriat",
  "Développement personnel",
  "Spiritualité",
  "Roman / Fiction",
  "Nouvelles / Recueil",
  "Contes & fables",
  "Théâtre",
  "Scénario (film / série)",
  "BD / Roman graphique",
  "Roman jeunesse (8-12 ans)",
  "Young Adult (ados)",
  "Biographie / Mémoires",
  "Essai",
  "Santé & Bien-être",
  "Cuisine",
  "Technologie",
  "Poésie / Recueil",
  "Développement enfants",
  "Finance & Investissement",
  "Livre enfant (3-8 ans)",
  "Livre de coloriage enfant",
  "Livre d'énigmes / Puzzles",
];

const LANGUAGES = ["Français", "English", "Español", "Português", "Deutsch", "Italiano", "Arabic", "Wolof"];

function readabilityScore(text: string): number {
  if (!text) return 0;
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 3).length || 1;
  const words = text.split(/\s+/).filter(w => w.length > 0);
  const wordCount = words.length || 1;
  const syllables = words.reduce((s, w) => s + Math.max(1, w.replace(/[^aeiouyàâéèêëîïôùûü]/gi, "").length), 0);
  const asl = wordCount / sentences;
  const asw = syllables / wordCount;
  const score = 206.835 - 1.015 * asl - 84.6 * asw;
  return Math.min(100, Math.max(0, Math.round(score)));
}

function readabilityLabel(score: number): { label: string; color: string } {
  if (score >= 70) return { label: "Très facile", color: "text-emerald-400" };
  if (score >= 55) return { label: "Facile", color: "text-green-400" };
  if (score >= 40) return { label: "Standard", color: "text-amber-400" };
  if (score >= 25) return { label: "Difficile", color: "text-orange-400" };
  return { label: "Expert", color: "text-red-400" };
}

interface Chapter { title: string; content: string; status: "pending" | "writing" | "done"; imageUrl?: string; generatingImage?: boolean; beat?: string; part?: string }

const countPages = (chs: { content?: string }[]) =>
  Math.round(chs.reduce((acc, c) => acc + (c.content?.split(/\s+/).filter(Boolean).length || 0), 0) / 250);

function exportToPDF(title: string, chapters: Chapter[]) {
  const content = chapters.map(c => `
    <div class="chapter">
      <h2>${c.title}</h2>
      ${c.imageUrl ? `<div class="chapter-illustration"><img src="${c.imageUrl}" alt="${c.title}" /></div>` : ""}
      <div class="chapter-body">${c.content
        .replace(/^[-*]\s+/gm, "")
        .replace(/^\d+\.\s+/gm, "")
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*(.*?)\*/g, "<em>$1</em>")
        .replace(/^#{1,3}\s+(.+)$/gm, "<strong>$1</strong>")
        .replace(/\n\n/g, "</p><p>")
        .replace(/\n/g, "<br>")}</div>
    </div>
  `).join('<div class="page-break"></div>');

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>${title}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Georgia', serif; font-size: 12pt; line-height: 1.8; color: #1a1a1a; background: white; }
    .cover-page { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; text-align: center; padding: 40px; border-bottom: 3px solid #6d28d9; }
    .cover-page h1 { font-size: 2.4em; font-weight: 900; color: #1a1a1a; margin-bottom: 20px; line-height: 1.2; }
    .cover-page .subtitle { font-size: 1em; color: #666; font-style: italic; margin-top: 40px; }
    .toc { padding: 40px 60px; page-break-after: always; }
    .toc h2 { font-size: 1.4em; font-weight: bold; margin-bottom: 20px; color: #6d28d9; text-transform: uppercase; letter-spacing: 2px; }
    .toc ol { list-style: none; }
    .toc ol li { padding: 6px 0; border-bottom: 1px dotted #ccc; display: flex; justify-content: space-between; font-size: 11pt; }
    .chapter { padding: 60px 70px 40px; }
    .chapter h2 { font-size: 1.6em; font-weight: bold; color: #1a1a1a; margin-bottom: 24px; padding-bottom: 12px; border-bottom: 2px solid #6d28d9; }
    .chapter-illustration { margin: 0 auto 28px; text-align: center; max-width: 480px; }
    .chapter-illustration img { width: 100%; border-radius: 8px; border: 1px solid #e5e7eb; }
    .chapter-body { font-size: 11pt; line-height: 1.9; color: #2a2a2a; }
    .chapter-body p { margin-bottom: 14px; }
    .chapter-body strong { color: #1a1a1a; }
    .page-break { page-break-after: always; }
    @media print {
      .page-break { page-break-after: always; }
      .chapter { page-break-inside: avoid-page; }
    }
  </style>
</head>
<body>
  <div class="cover-page">
    <h1>${title}</h1>
    <div class="subtitle">Créé avec BookAutomator · ${new Date().getFullYear()}</div>
  </div>
  <div class="page-break"></div>
  <div class="toc">
    <h2>Table des matières</h2>
    <ol>${chapters.map((c, i) => `<li><span>${i + 1}. ${c.title}</span></li>`).join("")}</ol>
  </div>
  ${content}
</body>
</html>`;

  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.onload = () => setTimeout(() => { win.print(); }, 300);
}

function StudioContent() {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("auto");
  const [title, setTitle] = useState(params.get("idea") || "");
  const [category, setCategory] = useState(params.get("category") || "");
  const [description, setDescription] = useState("");
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [generating, setGenerating] = useState(false);
  const [step, setStep] = useState<"config" | "plan" | "write" | "done">("config");
  const [assistedText, setAssistedText] = useState("");
  const [editingChapter, setEditingChapter] = useState<number | null>(null);
  const [currentBookId, setCurrentBookId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [writingStyle, setWritingStyle] = useState("Motivant");
  const [regenIdx, setRegenIdx] = useState<number | null>(null);
  const [bookDescription, setBookDescription] = useState("");
  const [generatingDesc, setGeneratingDesc] = useState(false);
  const [showDescription, setShowDescription] = useState(false);
  const [podcastIdx, setPodcastIdx] = useState<number | null>(null);
  const [podcastContent, setPodcastContent] = useState("");
  const [podcastScript, setPodcastScript] = useState("");
  const [podcastEpisodeTitle, setPodcastEpisodeTitle] = useState("");
  const [podcastTab, setPodcastTab] = useState<"plan" | "script">("plan");
  const [podcastPlaying, setPodcastPlaying] = useState(false);
  const podcastUtterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [generatingPodcast, setGeneratingPodcast] = useState(false);
  // New features
  const [language, setLanguage] = useState("Français");
  const [wordTarget, setWordTarget] = useState<number>(0);
  const [continueIdx, setContinueIdx] = useState<number | null>(null);
  const [continueInstruction, setContinueInstruction] = useState("");
  const [continueLoading, setContinueLoading] = useState(false);
  const [dialogueIdx, setDialogueIdx] = useState<number | null>(null);
  const [dialogueParagraph, setDialogueParagraph] = useState("");
  const [dialogueInstruction, setDialogueInstruction] = useState("");
  const [dialogueLoading, setDialogueLoading] = useState(false);
  const [versionIdx, setVersionIdx] = useState<number | null>(null);
  const [versions, setVersions] = useState<ChapterVersion[]>([]);
  const [consistencyResult, setConsistencyResult] = useState("");
  const [consistencyLoading, setConsistencyLoading] = useState(false);
  const [showConsistency, setShowConsistency] = useState(false);
  const [duplicatesResult, setDuplicatesResult] = useState("");
  const [duplicatesLoading, setDuplicatesLoading] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [booktokContent, setBooktokContent] = useState("");
  const [booktokLoading, setBooktokLoading] = useState(false);
  const [showBooktok, setShowBooktok] = useState(false);
  const [newsletterIdx, setNewsletterIdx] = useState<number | null>(null);
  const [newsletterContent, setNewsletterContent] = useState("");
  const [newsletterLoading, setNewsletterLoading] = useState(false);
  // Saved styles integration
  const [savedStyles, setSavedStyles] = useState<SavedStyle[]>([]);
  const [selectedStyleId, setSelectedStyleId] = useState<string>("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setSavedStyles(getSavedStyles()); }, []);

  const selectedStyle = savedStyles.find(s => s.id === selectedStyleId);
  const selectedStyleDescription = selectedStyle?.styleDescription || "";
  const selectedStyleExcerpts = selectedStyle?.excerpts || [];
  const [categoryFocus, setCategoryFocus] = useState("");
  const [categorySubStyles, setCategorySubStyles] = useState<string[]>([]);
  const [styleBrief, setStyleBrief] = useState("");
  const [scenario, setScenario] = useState("");
  const [themes, setThemes] = useState("");
  // Structure et nombres : vide = « Auto », tiré au hasard côté serveur pour éviter des livres tous pareils.
  const [structureId, setStructureId] = useState("auto");
  const [chapterCount, setChapterCount] = useState("");
  const [partCount, setPartCount] = useState("");
  const [twistCount, setTwistCount] = useState("");
  const [withImages, setWithImages] = useState(false);
  const [imageStyle, setImageStyle] = useState("");

  const isPoem = category.includes("Poési");
  const isKids = category.includes("enfant") && !category.includes("coloriage");
  const isRiddle = category.includes("nigme");
  const isColoring = category.includes("coloriage");
  const isNovel = isFictionCategory(category);
  const isIllustrated = isColoring || isKids || isRiddle;

  // ── Novel-specific state ──────────────────────────────────────────────────────
  const [novelCharacters, setNovelCharacters] = useState([
    { name: "", role: "Protagoniste", desc: "" },
  ]);
  const [novelTwists, setNovelTwists] = useState<string[]>([]);
  const [novelUniverse, setNovelUniverse] = useState("");
  const [novelGenre, setNovelGenre] = useState("Drame");
  const [novelBible, setNovelBible] = useState("");

  const addNovelChar = () => setNovelCharacters(prev => [...prev, { name: "", role: "", desc: "" }]);
  const removeNovelChar = (i: number) => setNovelCharacters(prev => prev.filter((_, j) => j !== i));
  const updateNovelChar = (i: number, field: "name" | "role" | "desc", val: string) =>
    setNovelCharacters(prev => prev.map((c, j) => j === i ? { ...c, [field]: val } : c));
  const addNovelTwist = () => setNovelTwists(prev => [...prev, ""]);
  const removeNovelTwist = (i: number) => setNovelTwists(prev => prev.filter((_, j) => j !== i));
  const updateNovelTwist = (i: number, val: string) => setNovelTwists(prev => prev.map((t, j) => j === i ? val : t));

  // ── Illustration generator ────────────────────────────────────────────────
  const fetchIllustration = async (subject: string, seed?: number): Promise<string | null> => {
    const type = isColoring ? "coloriage" : isKids ? "enfant" : "enigme";
    const s = seed ?? Math.floor(Math.random() * 99999);
    const styleKey = imageStyle || (isColoring ? "traits-epais" : isKids ? "aquarelle" : "enigme-simple");
    try {
      const url = `/api/illustration?type=${type}&subject=${encodeURIComponent(subject)}&style=${styleKey}&seed=${s}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  };

  const generatePlan = async () => {
    if (!title) return;
    setGenerating(true);
    setStep("plan");
    try {
      const payload: Record<string, unknown> = { action: "plan", title, category, description, mode, categoryFocus, categorySubStyles, styleBrief, scenario, themes, structure: structureId, chapterCount: chapterCount || null, partCount: partCount || null, twistCount: twistCount === "" ? null : twistCount };
      if (isNovel) {
        payload.novelCharacters = novelCharacters;
        payload.novelTwists = novelTwists.filter(t => t.trim());
        payload.novelUniverse = novelUniverse;
        payload.novelGenre = novelGenre;
      }
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.chapters) || data.chapters.length === 0)
        throw new Error(data.error || `HTTP ${res.status}`);
      const beats: unknown[] = Array.isArray(data.beats) ? data.beats : [];
      const parts: unknown[] = Array.isArray(data.parts) ? data.parts : [];
      const partOf: unknown[] = Array.isArray(data.partOf) ? data.partOf : [];
      if (data.bible) setNovelBible(data.bible);
      setChapters((data.chapters as unknown[]).map((t, i) => ({
        title: String(t),
        content: "",
        status: "pending",
        beat: typeof beats[i] === "string" ? beats[i] as string : "",
        part: typeof parts[Number(partOf[i]) - 1] === "string" ? parts[Number(partOf[i]) - 1] as string : undefined,
      })));
    } catch (e) {
      alert(`Plan non généré (${e instanceof Error ? e.message : "erreur"}). Un plan minimal est proposé, modifiable.`);
      setChapters([
        { title: "Introduction", content: "", status: "pending" },
        { title: "Développement", content: "", status: "pending" },
        { title: "Conclusion", content: "", status: "pending" },
      ]);
    }
    setGenerating(false);
  };

  const writeAllChapters = async () => {
    setStep("write");
    const book = newBook(title, category);
    setCurrentBookId(book.id);
    const updated = [...chapters];
    // Sauvegarde après chaque chapitre : un onglet fermé ne perd plus tout le livre.
    const persist = (): boolean => {
      try {
        saveBook({
          ...book,
          chapters: updated.map(c => ({ title: c.title, content: c.content })),
          pages: countPages(updated),
          checklistPct: 30,
          updatedAt: new Date().toISOString(),
        });
        return true;
      } catch (e) {
        alert(e instanceof Error ? e.message : "Sauvegarde impossible.");
        return false;
      }
    };
    let failed = 0;
    const summaries: string[] = [];
    let previousEnding = "";
    const openings: string[] = []; // ouverture de chaque chapitre déjà écrit, pour ne pas les répéter
    for (let i = 0; i < chapters.length; i++) {
      updated[i] = { ...updated[i], status: "writing" };
      setChapters([...updated]);
      try {
        const chPayload: Record<string, unknown> = { action: "chapter", title, chapterTitle: chapters[i].title, chapterIndex: i + 1, totalChapters: chapters.length, category, style: writingStyle, description: description || bookDescription, themes: themes || description, beat: chapters[i].beat || "", part: chapters[i].part || "", structure: structureId, scenario, savedStyleDescription: selectedStyleDescription, styleExcerpts: selectedStyleExcerpts, storySoFar: summaries.join("\n"), previousEnding, previousOpenings: openings, categoryFocus, categorySubStyles, styleBrief };
        if (isNovel) {
          chPayload.novelBible = novelBible;
          chPayload.novelGenre = novelGenre;
          chPayload.novelTwists = novelTwists.filter(t => t.trim());
        }
        const res = await fetch("/api/write", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(chPayload),
        });
        const data = await res.json();
        if (!res.ok || !data.content) throw new Error(data.error || `HTTP ${res.status}`);
        let text: string = data.content;
        // Attaques de paragraphe répétées : une seule relance ciblée, on garde la version la moins répétitive.
        const issues = repeatedOpenings(text, openings);
        if (issues.length > 0) {
          try {
            const retryRes = await fetch("/api/write", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...chPayload, avoidOpenings: issues }),
            });
            const retry = await retryRes.json();
            if (retryRes.ok && retry.content && repeatedOpenings(retry.content, openings).length < issues.length) text = retry.content;
          } catch { /* on garde la première version */ }
        }
        openings.push(chapterOpening(text));
        updated[i] = { ...updated[i], content: text, status: "done", generatingImage: (withImages || isColoring) };
        previousEnding = text.slice(-1200);
        if (i < chapters.length - 1) {
          // Mémoire pour les chapitres suivants ; un échec ici ne bloque pas le livre.
          try {
            const sumRes = await fetch("/api/write", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "chapter_summary", content: text, chapterTitle: chapters[i].title }),
            });
            const sum = await sumRes.json();
            if (sumRes.ok && sum.summary) summaries.push(`Chapitre ${i + 1} « ${chapters[i].title} » : ${sum.summary}`);
          } catch { /* résumé facultatif */ }
        }
      } catch {
        // Chapitre laissé « à écrire » plutôt que marqué terminé avec un texte vide.
        failed++;
        updated[i] = { ...updated[i], content: "", status: "pending" };
      }
      setChapters([...updated]);
      if (!persist()) break;

      // Generate illustration in background (non-blocking)
      if (withImages || isColoring) {
        const chapIdx = i;
        fetchIllustration(chapters[i].title, chapIdx * 7 + 13).then(url => {
          setChapters(prev => {
            const next = [...prev];
            next[chapIdx] = { ...next[chapIdx], imageUrl: url || undefined, generatingImage: false };
            return next;
          });
        });
      }
    }
    if (failed > 0) alert(`${failed} chapitre(s) n'ont pas pu être écrits (erreur ou limite de l'API). Ils restent « à écrire ».`);
    setStep("done");
  };

  const saveCurrentBook = useCallback(() => {
    if (!title || chapters.length === 0) return;
    const id = currentBookId || Date.now().toString();
    setCurrentBookId(id);
    // Fusion avec l'existant : ne pas écraser couverture, plateformes, ventes, tags…
    const existing = getBook(id) ?? { ...newBook(title, category), id };
    const book: Book = {
      ...existing,
      title,
      category,
      pages: countPages(chapters),
      checklistPct: Math.max(existing.checklistPct, step === "done" ? 40 : 20),
      chapters: chapters.map(c => ({ title: c.title, content: c.content })),
      updatedAt: new Date().toISOString(),
    };
    try {
      saveBook(book);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Sauvegarde impossible.");
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }, [title, category, chapters, currentBookId, step]);

  const updateChapterContent = (idx: number, content: string) => {
    setChapters(prev => prev.map((c, i) => i === idx ? { ...c, content } : c));
  };

  const regenerateChapter = async (idx: number) => {
    setRegenIdx(idx);
    setChapters(prev => prev.map((c, i) => i === idx ? { ...c, status: "writing" as const } : c));
    try {
      const regenPayload: Record<string, unknown> = {
        action: "regenerate",
        title,
        chapterTitle: chapters[idx].title,
        chapterIndex: idx + 1,
        totalChapters: chapters.length,
        category,
        style: writingStyle,
        description: description || bookDescription,
        themes: themes || description,
        beat: chapters[idx].beat || "",
        part: chapters[idx].part || "",
        structure: structureId,
        savedStyleDescription: selectedStyleDescription,
        allChapterTitles: chapters.map(c => c.title),
        prevChapterContent: idx > 0 ? chapters[idx - 1].content.slice(0, 600) : "",
        nextChapterContent: idx < chapters.length - 1 ? chapters[idx + 1].content.slice(0, 400) : "",
        categoryFocus,
        categorySubStyles,
        styleBrief,
      };
      if (isNovel) {
        regenPayload.novelBible = novelBible;
        regenPayload.novelGenre = novelGenre;
        regenPayload.novelTwists = novelTwists.filter(t => t.trim());
      }
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(regenPayload),
      });
      const data = await res.json();
      setChapters(prev => prev.map((c, i) => i === idx
        ? { ...c, content: data.content || c.content, status: "done" as const, generatingImage: (withImages || isColoring) ? true : c.generatingImage }
        : c
      ));
      // Regenerate illustration too if enabled
      if (withImages || isColoring) {
        const chTitle = chapters[idx].title;
        fetchIllustration(chTitle, Math.floor(Math.random() * 99999)).then(url => {
          setChapters(prev => prev.map((c, i) => i === idx ? { ...c, imageUrl: url || undefined, generatingImage: false } : c));
        });
      }
    } catch {
      setChapters(prev => prev.map((c, i) => i === idx ? { ...c, status: "done" as const } : c));
    }
    setRegenIdx(null);
    setEditingChapter(idx);
  };

  const generatePodcast = async (idx: number) => {
    setGeneratingPodcast(true);
    setPodcastIdx(idx);
    setPodcastContent("");
    setPodcastScript("");
    setPodcastEpisodeTitle("");
    setPodcastTab("plan");
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setPodcastPlaying(false);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "podcast",
          bookTitle: title,
          chapterTitle: chapters[idx].title,
          chapterIndex: idx + 1,
          content: chapters[idx].content,
          mode: "chapter",
        }),
      });
      const data = await res.json() as { podcast?: string; script?: string; episodeTitle?: string };
      setPodcastContent(data.podcast || "");
      setPodcastScript(data.script || "");
      setPodcastEpisodeTitle(data.episodeTitle || chapters[idx].title);
    } catch {
      setPodcastContent("Erreur lors de la génération. Réessaie.");
    }
    setGeneratingPodcast(false);
  };

  const podcastSpeak = () => {
    if (!podcastScript) return;
    window.speechSynthesis.cancel();
    const text = podcastScript.replace(/\[PAUSE\]/g, "...").replace(/\[EMPHASE\]/g, "");
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "fr-FR";
    utter.rate = 0.92;
    utter.pitch = 1.0;
    utter.onend = () => setPodcastPlaying(false);
    utter.onerror = () => setPodcastPlaying(false);
    podcastUtterRef.current = utter;
    window.speechSynthesis.speak(utter);
    setPodcastPlaying(true);
  };

  const podcastStop = () => {
    window.speechSynthesis.cancel();
    setPodcastPlaying(false);
  };

  const downloadPodcastScript = () => {
    if (!podcastScript) return;
    const blob = new Blob([podcastScript], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `podcast-script-${(podcastEpisodeTitle || "episode").replace(/[^a-z0-9]/gi, "-").toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const continueChapter = async (idx: number) => {
    if (!chapters[idx]?.content) return;
    setContinueLoading(true);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "continue", bookTitle: title, chapterTitle: chapters[idx].title, existingContent: chapters[idx].content, instruction: continueInstruction, style: writingStyle, language }),
      });
      const data = await res.json();
      if (data.continuation) {
        const updated = chapters[idx].content + "\n\n" + data.continuation;
        updateChapterContent(idx, updated);
        if (currentBookId) saveChapterVersion(currentBookId, idx, chapters[idx].content, "Avant continuation");
      }
    } catch { }
    setContinueLoading(false);
    setContinueIdx(null);
    setContinueInstruction("");
  };

  const runDialogue = async () => {
    if (!dialogueParagraph || !dialogueInstruction) return;
    setDialogueLoading(true);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dialogue", bookTitle: title, paragraph: dialogueParagraph, instruction: dialogueInstruction }),
      });
      const data = await res.json();
      if (data.result && dialogueIdx !== null) {
        if (currentBookId) saveChapterVersion(currentBookId, dialogueIdx, chapters[dialogueIdx].content, "Avant dialogue IA");
        const updated = chapters[dialogueIdx].content.replace(dialogueParagraph, data.result);
        updateChapterContent(dialogueIdx, updated === chapters[dialogueIdx].content ? chapters[dialogueIdx].content + "\n\n" + data.result : updated);
        setDialogueParagraph(data.result);
      }
    } catch { }
    setDialogueLoading(false);
  };

  const openVersions = (idx: number) => {
    if (!currentBookId) return;
    setVersions(getChapterVersions(currentBookId, idx));
    setVersionIdx(idx);
  };

  const restoreVersion = (v: ChapterVersion) => {
    if (versionIdx === null) return;
    if (currentBookId) saveChapterVersion(currentBookId, versionIdx, chapters[versionIdx].content, "Avant restauration");
    updateChapterContent(versionIdx, v.content);
    setVersionIdx(null);
  };

  const checkConsistency = async () => {
    if (chapters.length < 2) return;
    setConsistencyLoading(true);
    setShowConsistency(true);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "consistency", bookTitle: title, chapters: chapters.map(c => ({ title: c.title, content: c.content })) }),
      });
      const data = await res.json();
      setConsistencyResult(data.consistency || "");
    } catch { setConsistencyResult("Erreur lors de l'analyse."); }
    setConsistencyLoading(false);
  };

  const checkDuplicates = async () => {
    const fullText = chapters.map(c => c.content).join("\n\n");
    if (!fullText.trim()) return;
    setDuplicatesLoading(true);
    setShowDuplicates(true);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "duplicates", bookTitle: title, content: fullText }),
      });
      const data = await res.json();
      setDuplicatesResult(data.duplicates || "");
    } catch { setDuplicatesResult("Erreur lors de l'analyse."); }
    setDuplicatesLoading(false);
  };

  const generateBooktok = async () => {
    setBooktokLoading(true);
    setShowBooktok(true);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "booktok", bookTitle: title, category, description }),
      });
      const data = await res.json();
      setBooktokContent(data.booktok || "");
    } catch { setBooktokContent("Erreur."); }
    setBooktokLoading(false);
  };

  const generateNewsletter = async (idx: number) => {
    setNewsletterLoading(true);
    setNewsletterIdx(idx);
    setNewsletterContent("");
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "newsletter", bookTitle: title, chapterTitle: chapters[idx].title, chapterContent: chapters[idx].content }),
      });
      const data = await res.json();
      setNewsletterContent(data.newsletter || "");
    } catch { setNewsletterContent("Erreur."); }
    setNewsletterLoading(false);
  };

  const moveChapter = (idx: number, dir: -1 | 1) => {
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= chapters.length) return;
    setChapters(prev => {
      const n = [...prev];
      [n[idx], n[newIdx]] = [n[newIdx], n[idx]];
      return n;
    });
  };

  const improveText = async () => {
    if (!assistedText.trim()) return;
    setGenerating(true);
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "improve", text: assistedText }),
      });
      const data = await res.json();
      setAssistedText(data.improved || assistedText);
    } catch { }
    setGenerating(false);
  };

  const generateDescription = async () => {
    if (!title) return;
    setGeneratingDesc(true);
    const preview = chapters.slice(0, 4).map(c => c.title).join(", ");
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "description", title, category, chaptersPreview: preview }),
      });
      const data = await res.json();
      setBookDescription(data.description || "");
      setShowDescription(true);
    } catch { }
    setGeneratingDesc(false);
  };

  const inputClass = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none focus:border-purple-500/50";
  const selectClass = "w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-purple-500/50";

  const Modal = ({ title: t, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-[#1a1a2e] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-white/10">
          <h3 className="text-white font-semibold">{t}</h3>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-lg"><X size={14} className="text-white/40" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );

  return (
    <div className="p-4 md:p-8 min-h-screen">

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
            <>
              <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{consistencyResult}</pre>
              {consistencyResult && (
                <button onClick={() => navigator.clipboard.writeText(consistencyResult)}
                  className="mt-4 flex items-center gap-2 px-4 py-2 bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 rounded-xl text-sm transition-colors">
                  <Copy size={13} /> Copier
                </button>
              )}
            </>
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
              <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{duplicatesResult}</pre>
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

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">Studio d&apos;Écriture</h1>
          <p className="text-white/50">Romans · Non-fiction · Poésie · 3 modes IA</p>
        </div>
        {step === "done" && (
          <div className="flex gap-3">
            <button onClick={generateDescription} disabled={generatingDesc}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 border border-amber-500/30 hover:bg-amber-500/30 text-amber-300 rounded-xl text-sm font-medium transition-all disabled:opacity-50">
              {generatingDesc ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              Générer description
            </button>
            <button onClick={saveCurrentBook}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${saved ? "bg-emerald-500 text-white" : "bg-purple-500 hover:bg-purple-600 text-white"}`}>
              {saved ? <><CheckCircle size={14} /> Sauvegardé !</> : <><Save size={14} /> Sauvegarder</>}
            </button>
            <button onClick={() => router.push("/library")} className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
              <ArrowLeft size={14} /> Bibliothèque
            </button>
          </div>
        )}
      </div>

      {/* Description panel */}
      {showDescription && bookDescription && (
        <div className="mb-6 bg-amber-500/[0.08] border border-amber-500/20 rounded-2xl p-4 md:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-amber-300 font-semibold flex items-center gap-2">
              <AlignLeft size={15} /> Descriptions de vente générées
            </h3>
            <button onClick={() => setShowDescription(false)} className="text-white/30 hover:text-white text-sm">✕ Fermer</button>
          </div>
          <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{bookDescription}</pre>
          <button onClick={() => navigator.clipboard.writeText(bookDescription)}
            className="mt-4 flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 rounded-xl text-sm transition-colors">
            <Copy size={13} /> Copier tout
          </button>
        </div>
      )}

      {/* Podcast modal */}
      {podcastIdx !== null && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#13111e] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">

            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-pink-500 to-rose-600 flex items-center justify-center flex-shrink-0">
                  <Mic size={14} className="text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-white font-semibold text-sm leading-tight">Studio Podcast</h3>
                  <p className="text-white/40 text-xs truncate">{podcastEpisodeTitle || (podcastIdx !== null && chapters[podcastIdx] ? chapters[podcastIdx].title : "")}</p>
                </div>
              </div>
              <button onClick={() => { podcastStop(); setPodcastIdx(null); setPodcastContent(""); setPodcastScript(""); }}
                className="p-1.5 hover:bg-white/10 rounded-lg transition-colors flex-shrink-0">
                <X size={15} className="text-white/40" />
              </button>
            </div>

            {/* Tabs */}
            {!generatingPodcast && (podcastContent || podcastScript) && (
              <div className="flex gap-1 px-5 pt-4 pb-0">
                <button onClick={() => setPodcastTab("plan")}
                  className={`px-4 py-1.5 rounded-lg text-xs font-medium transition-colors ${podcastTab === "plan" ? "bg-pink-500/20 text-pink-300" : "text-white/40 hover:text-white/60"}`}>
                  📋 Plan épisode
                </button>
                <button onClick={() => setPodcastTab("script")}
                  className={`px-4 py-1.5 rounded-lg text-xs font-medium transition-colors ${podcastTab === "script" ? "bg-pink-500/20 text-pink-300" : "text-white/40 hover:text-white/60"}`}>
                  🎙️ Script complet
                </button>
              </div>
            )}

            {/* Content area */}
            <div className="flex-1 overflow-y-auto p-5">
              {generatingPodcast ? (
                <div className="flex flex-col items-center justify-center py-14 gap-4">
                  <div className="relative">
                    <div className="w-14 h-14 rounded-full bg-pink-500/10 flex items-center justify-center">
                      <Mic size={22} className="text-pink-400" />
                    </div>
                    <div className="absolute inset-0 rounded-full border-2 border-pink-500/30 animate-ping" />
                  </div>
                  <p className="text-white/70 text-sm font-medium">Génération plan + script en cours…</p>
                  <p className="text-white/30 text-xs">Plan détaillé + script word-for-word</p>
                </div>
              ) : podcastTab === "plan" ? (
                <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{podcastContent}</pre>
              ) : (
                <div>
                  {podcastScript ? (
                    <div>
                      <div className="flex items-center gap-2 mb-4 p-3 bg-pink-500/10 border border-pink-500/20 rounded-xl">
                        <div className={`w-2 h-2 rounded-full ${podcastPlaying ? "bg-pink-400 animate-pulse" : "bg-white/20"}`} />
                        <span className="text-pink-300 text-xs font-medium">{podcastPlaying ? "Lecture en cours…" : "Script prêt à lire"}</span>
                      </div>
                      <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{podcastScript}</pre>
                    </div>
                  ) : (
                    <p className="text-white/30 text-sm text-center py-8">Script non disponible</p>
                  )}
                </div>
              )}
            </div>

            {/* Audio player + actions */}
            {!generatingPodcast && (podcastContent || podcastScript) && (
              <div className="p-4 border-t border-white/10 space-y-3">

                {/* Audio controls */}
                {podcastScript && (
                  <div className="flex items-center gap-3 p-3 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                    <div className="flex items-center gap-2">
                      {!podcastPlaying ? (
                        <button onClick={podcastSpeak}
                          className="flex items-center gap-2 px-4 py-2 bg-pink-500 hover:bg-pink-600 text-white rounded-lg text-xs font-semibold transition-colors">
                          <Play size={12} fill="white" /> Écouter
                        </button>
                      ) : (
                        <button onClick={podcastStop}
                          className="flex items-center gap-2 px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold transition-colors">
                          ⏹ Stop
                        </button>
                      )}
                    </div>
                    <div className="text-white/30 text-xs">
                      {podcastPlaying ? "Voix de synthèse • fr-FR" : "Lecture audio via synthèse vocale"}
                    </div>
                  </div>
                )}

                {/* Copy / Download / Close */}
                <div className="flex items-center gap-2">
                  <button onClick={() => navigator.clipboard.writeText(podcastTab === "plan" ? podcastContent : podcastScript)}
                    className="flex items-center gap-2 px-3 py-2 bg-pink-500/15 hover:bg-pink-500/25 text-pink-300 rounded-lg text-xs transition-colors">
                    <Copy size={12} /> Copier {podcastTab === "plan" ? "plan" : "script"}
                  </button>
                  {podcastScript && (
                    <button onClick={downloadPodcastScript}
                      className="flex items-center gap-2 px-3 py-2 bg-white/[0.05] hover:bg-white/10 text-white/60 rounded-lg text-xs transition-colors">
                      <FileDown size={12} /> Télécharger .txt
                    </button>
                  )}
                  <button onClick={() => { podcastStop(); setPodcastIdx(null); setPodcastContent(""); setPodcastScript(""); }}
                    className="px-3 py-2 bg-white/[0.04] hover:bg-white/10 text-white/40 rounded-lg text-xs transition-colors ml-auto">
                    Fermer
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode selector */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4 mb-8">
        {MODES.map(({ id, icon: Icon, label, desc, color }) => (
          <button key={id} onClick={() => { setMode(id); setStep("config"); setChapters([]); setSaved(false); setShowDescription(false); }}
            className={`bg-white/[0.03] border rounded-2xl p-5 text-left transition-all duration-200 ${mode === id ? "border-purple-500/50" : "border-white/[0.06] hover:border-white/10"}`}>
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${color} flex items-center justify-center mb-3`}><Icon size={18} className="text-white" /></div>
            <p className="text-white font-semibold text-sm mb-1">{label}</p>
            <p className="text-white/40 text-xs">{desc}</p>
          </button>
        ))}
      </div>

      {(mode === "auto" || mode === "hybrid") && (
        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
          {step === "config" && (
            <div className="space-y-4">
              <h2 className="text-white font-semibold text-lg">Configuration du livre</h2>
              <div>
                <label className="text-white/60 text-sm mb-2 block">Titre / Idée du livre *</label>
                <input value={title} onChange={e => setTitle(e.target.value)}
                  placeholder="Ex: Gagner 1000€/mois en ligne depuis l'Afrique" className={inputClass} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                <div>
                  <label className="text-white/60 text-sm mb-2 block">Catégorie</label>
                  <select value={category} onChange={e => {
                    const v = e.target.value;
                    setCategory(v);
                    setCategorySubStyles([]);
                    setStyleBrief("");
                    // Auto-enable images for illustrated books
                    const autoImg = v.includes("coloriage") || (v.includes("enfant") && !v.includes("coloriage"));
                    setWithImages(autoImg);
                    setImageStyle(v.includes("coloriage") ? "traits-epais" : v.includes("enfant") ? "aquarelle" : "enigme-simple");
                  }} className={selectClass}>
                    <option value="">Choisir...</option>
                    {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-white/60 text-sm mb-2 block">Pages cibles</label>
                  <select className={selectClass}>
                    <option>50-80 pages</option>
                    <option>80-150 pages</option>
                    <option>150-250 pages</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-white/60 text-sm mb-2 block">
                  {isPoem ? "Genre(s) poétique(s)" : isNovel ? "Style(s) narratif(s)" : "Style(s) d'écriture"}
                  {categorySubStyles.length > 0 && <span className="ml-2 text-purple-400 text-xs">({categorySubStyles.length} sélectionné{categorySubStyles.length > 1 ? "s" : ""} — fusion créative)</span>}
                </label>
                <div className="flex flex-wrap gap-2">
                  {(isPoem
                    ? POEM_FORMS.map(f => f.name)
                    : isNovel
                    ? ["Immersif & sensoriel","Psychologique","Cinématographique","Poétique","Haletant & tendu","1ère personne","3ème omniscient","Multi-POV","Non-linéaire","Flash-backs","Gothique","Dark Academia","Cozy","Épistolaire"]
                    : category.includes("Business") || category.includes("Entrepren")
                    ? ["Guide pratique","Storytelling entrepreneur","Leadership & vision","Étude de cas","Manifeste","Pour débutants","Basé sur des données","Anti-manuel","Méthode & framework","Biographie d'entrepreneur"]
                    : category.includes("inance") || category.includes("nvestiss")
                    ? ["Épargne & budget","Bourse & dividendes","Immobilier","Crypto & DeFi","Liberté financière","Trading actif","Revenus passifs","Pour jeunes","Anti-dettes","FIRE method"]
                    : (category.includes("ant") || category.includes("Bien")) && !category.includes("nfant")
                    ? ["Nutrition & alimentation","Fitness & performance","Santé mentale","Médecine naturelle","Anti-âge","Santé holistique","Santé féminine","Santé intestinale","Sommeil & récupération","Gestion du stress"]
                    : category.includes("piritual")
                    ? ["Sagesse orientale","Foi chrétienne","Islam & soufisme","Éveil intérieur","Stoïcisme","Yoga & Ayurveda","Animisme & traditions","Méditation profonde","Chamanisme","Kabbale & mystique"]
                    : category.includes("veloppement") && !category.includes("nfant")
                    ? ["Coach-action","Memoir & récit","Science comportementale","Philosophie pratique","Pour introvertis","Relations & amour","Carrière & ambition","Confiance en soi","Productivité","Trauma & guérison"]
                    : category.includes("uisine")
                    ? ["Cuisine traditionnelle","Cuisine fusion","Cuisine santé","Pâtisserie & boulangerie","Végane","Cuisines africaines","Cuisine asiatique","Méditerranéenne","Street food","Cuisine rapide"]
                    : category.includes("echnolog")
                    ? ["Tutoriel pratique","Architecture & systèmes","IA & futur","Vulgarisation","Cybersécurité","No-code / Low-code","Mobile & Apps","Cloud & DevOps","Gaming & game design","Data & ML"]
                    : category.includes("veloppement") && category.includes("nfant")
                    ? ["Montessori","Parentalité positive","Éveil & motricité","Valeurs & émotions","Adolescents","École & apprentissage","Dys & TSA","Discipline bienveillante","Langage des signes bébé","Jeux éducatifs"]
                    : ["Motivant","Storytelling","Académique","Humoristique","Dramatique"]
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
                  <p className="text-purple-400/60 text-xs mt-2">✨ L'IA va fusionner ces styles en une voix unique et cohérente</p>
                )}
                <div className="mt-3">
                  <label className="text-white/50 text-xs mb-1.5 block">Brief d'écriture (optionnel) — décris ton style en tes propres mots</label>
                  <textarea
                    value={styleBrief}
                    onChange={e => setStyleBrief(e.target.value)}
                    rows={2}
                    placeholder="Ex: Écris comme Alain Mabanckou, style oral avec humour, phrases courtes, beaucoup de dialogues. Ou: Prose dense et lyrique à la Marguerite Yourcenar, peu de dialogues, longues phrases contemplatives..."
                    className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none placeholder-white/20 resize-none"
                  />
                </div>
                {savedStyles.length > 0 && (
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
                      <p className="text-white/20 text-xs mt-1.5">⏱️ Génération ~15-30 sec par illustration via Pollinations AI</p>
                    </div>
                  )}
                </div>
              )}

              {/* ── Focus spécifique par catégorie ── */}
              {category && !isNovel && !isPoem && !isKids && !isColoring && !isRiddle && (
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
                    <div className="space-y-2">
                      {NOVEL_GENRE_FAMILIES.map(fam => (
                        <div key={fam.family}>
                          <p className="text-white/30 text-[11px] uppercase tracking-wide mb-1">{fam.family}</p>
                          <div className="flex flex-wrap gap-2">
                            {fam.genres.map(({ name: g }) => (
                              <button key={g} type="button" onClick={() => setNovelGenre(g)} aria-pressed={novelGenre === g}
                                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${novelGenre === g ? "bg-rose-500 text-white" : "bg-white/5 text-white/40 hover:text-white"}`}>
                                {g}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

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
                </div>
              )}

              {!isNovel && (
                <div>
                  <label className="text-white/60 text-sm mb-2 block">Brief (optionnel)</label>
                  <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3}
                    placeholder="Décris ton audience, le ton, le message principal..." className={`${inputClass} resize-none`} />
                </div>
              )}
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
              {!isPoem && (
                <div className="space-y-3">
                  <div>
                    <label className="text-white/60 text-sm mb-2 block">Thèmes à traiter (optionnel)</label>
                    <input value={themes} onChange={e => setThemes(e.target.value)}
                      placeholder={isNovel ? "Ex: exil, filiation, pardon, ambition" : "Ex: discipline, gestion du temps, confiance en soi"}
                      className={inputClass} />
                  </div>
                  <div>
                    <label className="text-white/60 text-sm mb-2 block">
                      {isNovel ? "Scénario / trame de l'histoire (optionnel)" : "Déroulé / scénario du livre (optionnel)"}
                    </label>
                    <textarea value={scenario} onChange={e => setScenario(e.target.value)} rows={5}
                      placeholder={isNovel
                        ? "Raconte l'histoire dans les grandes lignes : début, rebondissements, fin. Le plan la suivra dans l'ordre et l'IA complétera le reste."
                        : "Décris le parcours du lecteur : point de départ, étapes, transformation finale. Le plan suivra cet ordre."}
                      className={`${inputClass} resize-y`} />
                    <p className="text-white/25 text-xs mt-1">{scenario.length}/4000 caractères · chaque chapitre recevra sa propre feuille de route, modifiable avant l&apos;écriture.</p>
                  </div>
                </div>
              )}
              <button onClick={generatePlan} disabled={!title || generating}
                className="flex items-center gap-2 px-6 py-3 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 text-white rounded-xl font-medium transition-colors">
                {generating ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                {isPoem ? "Générer le recueil" : "Générer le plan"} <ChevronRight size={16} />
              </button>
            </div>
          )}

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
                  <button onClick={writeAllChapters}
                    className="flex items-center gap-2 px-5 py-2 bg-purple-500 hover:bg-purple-600 text-white rounded-xl text-sm font-medium">
                    <Zap size={14} /> {isPoem ? "Écrire tous les poèmes" : "Écrire tout le livre"}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                {chapters.map((ch, i) => (
                  <div key={i}>
                  {ch.part && ch.part !== chapters[i - 1]?.part && (
                    <p className="text-purple-300/80 text-xs font-semibold uppercase tracking-wide mt-4 mb-1">{ch.part}</p>
                  )}
                  <div className="flex items-center gap-3 p-3 bg-white/[0.03] rounded-xl border border-white/[0.06]">
                    <div className="flex flex-col gap-0.5">
                      <button onClick={() => moveChapter(i, -1)} disabled={i === 0} className="text-white/20 hover:text-white disabled:opacity-20 transition-colors"><ArrowUp size={10} /></button>
                      <button onClick={() => moveChapter(i, 1)} disabled={i === chapters.length - 1} className="text-white/20 hover:text-white disabled:opacity-20 transition-colors"><ArrowDown size={10} /></button>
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
                    <button onClick={() => setChapters(prev => prev.filter((_, j) => j !== i))} className="text-white/20 hover:text-red-400 transition-colors"><Trash2 size={13} /></button>
                  </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(step === "write" || step === "done") && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-white font-semibold">{title}</h2>
                  <p className="text-white/40 text-sm">{chapters.filter(c => c.status === "done").length}/{chapters.length} {isPoem ? "poèmes" : "chapitres"}</p>
                </div>
                {step === "done" && (
                  <button onClick={saveCurrentBook}
                    className={`flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-medium transition-all ${saved ? "bg-emerald-500 text-white" : "bg-purple-500 hover:bg-purple-600 text-white"}`}>
                    {saved ? <><CheckCircle size={14} /> Sauvegardé !</> : <><Save size={14} /> Sauvegarder</>}
                  </button>
                )}
              </div>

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
                      {ch.status === "done" && (
                        <div className="flex items-center gap-1">
                          <button onClick={e => { e.stopPropagation(); generatePodcast(i); }}
                            className="p-1 hover:bg-white/10 rounded-lg transition-colors" title="Podcast">
                            <Mic size={11} className={`text-white/30 hover:text-pink-400 ${generatingPodcast && podcastIdx === i ? "animate-pulse text-pink-400" : ""}`} />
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
                    {ch.status === "writing" && <p className="text-purple-300/60 text-xs animate-pulse px-4 pb-3">Rédaction en cours...</p>}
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
                        <textarea value={ch.content} onChange={e => updateChapterContent(i, e.target.value)} rows={14}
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
                              fetchIllustration(ch.title, Math.floor(Math.random() * 99999)).then(url => {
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
                  <button onClick={() => exportToPDF(title, chapters)}
                    className="flex items-center gap-2 px-4 py-2 bg-red-500/20 border border-red-500/30 hover:bg-red-500/30 text-red-300 rounded-xl text-sm font-medium transition-colors">
                    <FileDown size={14} /> Exporter en PDF
                  </button>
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
                  <button onClick={checkConsistency} disabled={consistencyLoading}
                    className="flex items-center gap-2 px-4 py-2 bg-violet-500/20 border border-violet-500/30 hover:bg-violet-500/30 text-violet-300 rounded-xl text-sm transition-colors disabled:opacity-50">
                    {consistencyLoading ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />} Cohérence
                  </button>
                  <button onClick={checkDuplicates} disabled={duplicatesLoading}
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
        </div>
      )}

      {mode === "assisted" && (
        <div className="space-y-4">
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
            <div className="mb-4">
              <label className="text-white/60 text-sm mb-2 block">Titre du projet (pour la sauvegarde)</label>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Mon livre..." className={inputClass} />
            </div>
            <h2 className="text-white font-semibold text-lg mb-4">Mode Assisté — Tu écris, l&apos;IA améliore</h2>
            <textarea ref={textareaRef} value={assistedText} onChange={e => setAssistedText(e.target.value)} rows={18}
              placeholder="Commence à écrire ici... L'IA améliorera le style, corrigera les fautes et enrichira le vocabulaire."
              className="w-full bg-white/5 border border-white/10 rounded-xl px-5 py-4 text-white placeholder-white/20 text-sm focus:outline-none focus:border-purple-500/50 resize-none leading-relaxed font-serif" />
            <div className="flex gap-3 mt-4">
              <button onClick={improveText} disabled={generating || !assistedText.trim()}
                className="flex items-center gap-2 px-5 py-2.5 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-colors">
                {generating ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}
                Améliorer avec l&apos;IA
              </button>
              <button onClick={() => {
                const blob = new Blob([`# ${title || "Mon texte"}\n\n${assistedText}`], { type: "text/plain;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url; a.download = `${(title || "texte").replace(/\s+/g, "_")}.txt`; a.click();
                URL.revokeObjectURL(url);
              }} className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
                <FileText size={14} /> Exporter
              </button>
              <button onClick={() => navigator.clipboard.writeText(assistedText)} className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
                <Copy size={14} /> Copier
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="p-8 text-white/50">Chargement...</div>}>
      <StudioContent />
    </Suspense>
  );
}

