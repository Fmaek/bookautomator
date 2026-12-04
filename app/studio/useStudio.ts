"use client";
// Toute la logique du Studio (état, génération, analyses) ; l'affichage est dans page.tsx et ses composants.
import { useState, useRef, useCallback, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { mergeBible } from "@/lib/bible";
import { saveBook, newBook, getBook, saveChapterVersion, getChapterVersions, type Book, type ChapterVersion } from "@/lib/books";
import { saveIllustration } from "@/lib/illustrations";
import { getSavedStyles, type SavedStyle } from "@/lib/styles";
import { parseStudioPrefill, PREFILL_KEY, type StudioPrefill } from "@/lib/studioOptions";
import { isFictionCategory } from "@/lib/genres";
import { repeatedOpenings, chapterOpening } from "@/lib/repetition";
import { conventionsFor } from "@/lib/bookLayout";
import { callWrite, errorMessage, streamWrite } from "@/lib/api";

const DRAFT_PAINT_MS = 150; // fréquence max. de rafraîchissement du chapitre qui s'écrit
import { Mode, Chapter, countPages } from "./shared";
import { useAnalysis } from "./useAnalysis";

export function useStudio() {
  const params = useSearchParams();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("auto");
  const [title, setTitle] = useState(params.get("idea") || "");
  const [authorName, setAuthorName] = useState("");
  const [category, setCategory] = useState(params.get("category") || "");
  const [description, setDescription] = useState(params.get("description") || "");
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
  const analysis = useAnalysis({ chapters, setChapters, title, currentBookId });
  const { checkConsistency, checkDuplicates, checkNewChapter } = analysis;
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
  const [diffIdx, setDiffIdx] = useState<number | null>(null); // version de l'historique dont on montre l'avant / après
  const [versions, setVersions] = useState<ChapterVersion[]>([]);
  const autoCheckDone = useRef(false);
  const stopRef = useRef(false); // « Pause » : finit le chapitre en cours puis s'arrête
  const abortRef = useRef<AbortController | null>(null); // « Arrêter maintenant » : coupe le chapitre en cours
  const stopNow = () => { stopRef.current = true; setPausing(true); abortRef.current?.abort(); };
  const [pausing, setPausing] = useState(false);
  const [oneByOne, setOneByOne] = useState(false);
  const [checkEach, setCheckEach] = useState(true); // vérifier la cohérence de chaque chapitre dès qu'il est écrit
  const [checking, setChecking] = useState<number | null>(null); // chapitre en cours de vérification
  const [writeError, setWriteError] = useState("");
  const [booktokContent, setBooktokContent] = useState("");
  const [booktokLoading, setBooktokLoading] = useState(false);
  const [showBooktok, setShowBooktok] = useState(false);
  const [newsletterIdx, setNewsletterIdx] = useState<number | null>(null);
  const [newsletterContent, setNewsletterContent] = useState("");
  const [newsletterLoading, setNewsletterLoading] = useState(false);
  // Saved styles integration
  const [savedStyles, setSavedStyles] = useState<SavedStyle[]>([]);
  const [selectedStyleId, setSelectedStyleId] = useState<string>(params.get("styleId") || ""); // ?styleId= : style envoyé par la page Inspiration
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture initiale après montage (localStorage, URL ou serveur local, absents au rendu serveur)
  useEffect(() => { setSavedStyles(getSavedStyles()); }, []);

  const selectedStyle = savedStyles.find(s => s.id === selectedStyleId);
  const selectedStyleDescription = selectedStyle?.styleDescription || "";
  const selectedStyleExcerpts = selectedStyle?.excerpts || [];
  const [categoryFocus, setCategoryFocus] = useState("");
  const [categorySubStyles, setCategorySubStyles] = useState<string[]>([]);
  const [styleBrief, setStyleBrief] = useState("");
  const [scenario, setScenario] = useState("");
  // Formulaire court par défaut : seul l'essentiel de la catégorie est visible.
  const [showAdvanced, setShowAdvanced] = useState(false);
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
  // bookId connu → l'image est aussi sauvegardée (IndexedDB) pour la version livre et l'EPUB.
  const fetchIllustration = async (subject: string, seed?: number, bookId?: string | null, idx?: number): Promise<string | null> => {
    const type = isColoring ? "coloriage" : isKids ? "enfant" : "enigme";
    const s = seed ?? Math.floor(Math.random() * 99999);
    const styleKey = imageStyle || (isColoring ? "traits-epais" : isKids ? "aquarelle" : "enigme-simple");
    try {
      const url = `/api/illustration?type=${type}&subject=${encodeURIComponent(subject)}&style=${styleKey}&seed=${s}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      if (bookId && idx !== undefined) void saveIllustration(bookId, idx, blob);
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
      if (typeof data.bible === "string" && data.bible.trim()) setNovelBible(data.bible);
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

  // Écrit les chapitres encore vides, dans l'ordre. Reprend là où l'écriture s'était arrêtée (quota, réseau, pause,
  // onglet fermé) : les chapitres déjà écrits sont gardés et servent de contexte. `limit` = 1 : chapitre par chapitre.
  const writeChapters = async (limit = Infinity) => {
    setStep("write");
    stopRef.current = false;
    setPausing(false);
    const saved = currentBookId ? getBook(currentBookId) : null;
    const book = saved ?? newBook(title, category);
    setCurrentBookId(book.id);
    const updated: Chapter[] = chapters.map(c => (c.status === "writing" ? { ...c, status: c.content.trim() ? "done" : "pending" } : c));
    // Bible du livre : variable locale, car elle grandit pendant la boucle (l'état React n'est pas relu entre deux chapitres).
    let bible = novelBible;
    // Sauvegarde après chaque chapitre : un onglet fermé ne perd plus tout le livre.
    const persist = (): boolean => {
      try {
        saveBook({
          ...(getBook(book.id) ?? book),
          title,
          category,
          chapters: updated.map(c => ({ title: c.title, content: c.content, part: c.part })),
          authorName: authorName.trim() || book.authorName,
          genre: isNovel ? novelGenre : book.genre,
          bible: bible || book.bible,
          pages: countPages(updated),
          checklistPct: Math.max(book.checklistPct, 30),
          updatedAt: new Date().toISOString(),
        });
        return true;
      } catch (e) {
        alert(e instanceof Error ? e.message : "Sauvegarde impossible.");
        return false;
      }
    };
    // Mémoire de l'histoire : résumé IA si on l'a, sinon début et fin du chapitre (aucun appel en plus).
    const memoryOf = (c: Chapter, i: number) =>
      `Chapitre ${i + 1} « ${c.title} » : ${c.summary || `${c.content.slice(0, 300)} … ${c.content.slice(-300)}`}`;
    const openings = updated.filter(c => c.status === "done").map(c => chapterOpening(c.content));
    let failed = 0;
    let written = 0;
    for (let i = 0; i < updated.length; i++) {
      if (updated[i].status === "done") continue;
      if (written >= limit || stopRef.current) break;
      updated[i] = { ...updated[i], status: "writing" };
      setChapters([...updated]);
      let latestDraft = "";
      const storySoFar = updated.slice(0, i).map((c, j) => (c.status === "done" ? memoryOf(c, j) : "")).filter(Boolean).join("\n");
      const previousEnding = updated[i - 1]?.status === "done" ? updated[i - 1].content.slice(-1200) : "";
      try {
        const chPayload: Record<string, unknown> = { action: "chapter", title, chapterTitle: updated[i].title, chapterIndex: i + 1, totalChapters: updated.length, category, style: writingStyle, description: description || bookDescription, themes: themes || description, beat: updated[i].beat || "", part: updated[i].part || "", structure: structureId, scenario, savedStyleDescription: selectedStyleDescription, styleExcerpts: selectedStyleExcerpts, storySoFar, previousEnding, previousOpenings: openings, categoryFocus, categorySubStyles, styleBrief };
        chPayload.novelBible = bible; // tous les types de livre (le serveur la place selon la catégorie)
        if (isNovel) {
          chPayload.novelGenre = novelGenre;
          chPayload.novelTwists = novelTwists.filter(t => t.trim());
        }
        // Le chapitre s'affiche pendant qu'il s'écrit (rafraîchi toutes les 150 ms au plus, pour rester fluide).
        let lastPaint = 0;
        abortRef.current = new AbortController();
        const data = await streamWrite<{ content?: string }>(chPayload, draft => {
          latestDraft = draft;
          const now = Date.now();
          if (now - lastPaint < DRAFT_PAINT_MS) return;
          lastPaint = now;
          setChapters(prev => prev.map((c, j) => (j === i ? { ...c, draft } : c)));
        }, abortRef.current.signal);
        if (!data.content) throw new Error("Chapitre vide renvoyé par l'IA");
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
        written++;
        if (i < updated.length - 1) {
          // Mémoire pour les chapitres suivants ; un échec ici ne bloque pas le livre.
          try {
            const sumRes = await fetch("/api/write", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "chapter_summary", content: text, chapterTitle: updated[i].title, bible }),
            });
            const sum = await sumRes.json();
            if (sumRes.ok && sum.summary) updated[i] = { ...updated[i], summary: sum.summary };
            // Ce que le chapitre vient d'inventer (personnage, lieu, règle…) rejoint la bible des chapitres suivants.
            if (sumRes.ok) {
              const grown = mergeBible(bible, sum.bibleAdditions);
              if (grown !== bible) { bible = grown; setNovelBible(grown); }
            }
          } catch { /* résumé facultatif */ }
        }
        // Vérifié tout de suite contre ce qui précède : les incohérences se corrigent avant d'être recopiées plus loin.
        if (checkEach && i > 0) {
          setChecking(i);
          await checkNewChapter(i, updated, storySoFar);
          setChecking(null);
        }
      } catch (e) {
        // « Arrêter maintenant » : le texte déjà écrit est gardé ; « Continuer » pourra le compléter.
        if (abortRef.current?.signal.aborted) {
          failed++; // garde le message ci-dessous affiché après la boucle
          const kept = latestDraft.trim();
          updated[i] = kept ? { ...updated[i], content: kept, status: "done" } : { ...updated[i], content: "", status: "pending" };
          setChapters([...updated]);
          persist();
          setWriteError(kept
            ? `Chapitre ${i + 1} arrêté : ${kept.split(/\s+/).length} mots gardés. Le bouton « Continuer » de ce chapitre le complète.`
            : `Chapitre ${i + 1} arrêté avant le premier mot : il reste à écrire.`);
          break;
        }
        // Chapitre laissé « à écrire » plutôt que marqué terminé avec un texte vide ; on s'arrête pour ne pas
        // enchaîner les échecs (quota épuisé) : le bouton « Écrire les chapitres restants » relance d'ici.
        failed++;
        updated[i] = { ...updated[i], content: "", status: "pending" };
        setChapters([...updated]);
        persist();
        setWriteError(`Arrêt au chapitre ${i + 1} : ${e instanceof Error ? e.message : "erreur"}. Les chapitres écrits sont sauvegardés ; reprends quand tu veux.`);
        break;
      }
      setChapters([...updated]);
      if (!persist()) break;

      // Illustration en arrière-plan (non bloquant)
      if (withImages || isColoring) {
        const chapIdx = i;
        fetchIllustration(updated[i].title, chapIdx * 7 + 13, book.id, chapIdx).then(url => {
          setChapters(prev => {
            const next = [...prev];
            next[chapIdx] = { ...next[chapIdx], imageUrl: url || undefined, generatingImage: false };
            return next;
          });
        });
      }
    }
    // Pages liminaires attendues pour ce type d'œuvre (préface, introduction, personnages…), une fois le livre complet.
    const frontKinds = conventionsFor(category).front;
    const complete = updated.every(c => c.status === "done");
    if (complete && frontKinds.length > 0 && !getBook(book.id)?.frontMatter?.length) {
      try {
        const res = await fetch("/api/write", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "front_matter", title, category, genre: isNovel ? novelGenre : undefined, pieces: frontKinds,
            chapters: updated.map(c => ({ title: c.title, excerpt: c.content.slice(0, 400) })) }),
        });
        const data = await res.json();
        const savedBook = getBook(book.id);
        if (res.ok && Array.isArray(data.pieces) && data.pieces.length && savedBook) saveBook({ ...savedBook, frontMatter: data.pieces });
      } catch { /* la page « livre » propose de les ajouter plus tard */ }
    }
    if (!failed) setWriteError("");
    setPausing(false);
    setStep("done");
  };

  const saveCurrentBook = useCallback((): string | null => {
    if (!title || chapters.length === 0) return null;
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
      chapters: chapters.map(c => ({ title: c.title, content: c.content, part: c.part })),
      authorName: authorName.trim() || existing.authorName,
      genre: isNovel ? novelGenre : existing.genre,
      bible: novelBible || existing.bible,
      description: bookDescription || existing.description,
      updatedAt: new Date().toISOString(),
    };
    try {
      saveBook(book);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Sauvegarde impossible.");
      return null;
    }
    // Illustrations générées avant la première sauvegarde (livre sans id) : on les persiste maintenant.
    chapters.forEach((c, i) => {
      if (c.imageUrl?.startsWith("blob:")) fetch(c.imageUrl).then(r => r.blob()).then(b => saveIllustration(id, i, b)).catch(() => {});
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    return id;
  }, [title, category, chapters, currentBookId, step, authorName, isNovel, novelGenre, bookDescription, novelBible]);

  const updateChapterContent = (idx: number, content: string) => {
    setChapters(prev => prev.map((c, i) => i === idx ? { ...c, content } : c));
  };

  const regenerateChapter = async (idx: number) => {
    // Ce qui ne plaît pas : transmis à l'IA (sinon elle réécrit sous un autre angle).
    const instruction = window.prompt(
      `Régénérer « ${chapters[idx].title} ».\nQu'est-ce qui ne te plaît pas ? (facultatif : ton, rythme, trop long, plus de dialogues…)`, "");
    if (instruction === null) return; // annulé
    const previous = chapters[idx].content;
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
        instruction: instruction.trim(),
      };
      regenPayload.novelBible = novelBible;
      if (isNovel) {
        regenPayload.novelGenre = novelGenre;
        regenPayload.novelTwists = novelTwists.filter(t => t.trim());
      }
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(regenPayload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.content) throw new Error(data.error || `HTTP ${res.status}`);
      // L'ancienne version reste dans l'historique du chapitre, et le livre sauvegardé est mis à jour.
      if (currentBookId && previous) saveChapterVersion(currentBookId, idx, previous, "Avant régénération");
      setChapters(prev => prev.map((c, i) => i === idx
        ? { ...c, content: data.content, status: "done" as const, generatingImage: (withImages || isColoring) ? true : c.generatingImage }
        : c
      ));
      const saved = currentBookId ? getBook(currentBookId) : null;
      if (saved?.chapters[idx]) {
        try {
          saveBook({ ...saved, chapters: saved.chapters.map((c, i) => i === idx ? { ...c, content: data.content } : c), updatedAt: new Date().toISOString() });
        } catch (e) { alert(e instanceof Error ? e.message : "Sauvegarde impossible."); }
      }
      // Ce qui a changé : l'historique s'ouvre sur l'avant / après de la version remplacée.
      if (currentBookId && previous) { openVersions(idx); setDiffIdx(0); }
      // Regenerate illustration too if enabled
      if (withImages || isColoring) {
        const chTitle = chapters[idx].title;
        // eslint-disable-next-line react-hooks/purity -- appelé dans un gestionnaire d'événement, pas pendant le rendu
        fetchIllustration(chTitle, Math.floor(Math.random() * 99999), currentBookId, idx).then(url => {
          setChapters(prev => prev.map((c, i) => i === idx ? { ...c, imageUrl: url || undefined, generatingImage: false } : c));
        });
      }
    } catch (e) {
      setChapters(prev => prev.map((c, i) => i === idx ? { ...c, status: "done" as const } : c));
      alert(`Régénération impossible : ${e instanceof Error ? e.message : "erreur inconnue"}. Le texte précédent est conservé.`);
    }
    setRegenIdx(null);
    setEditingChapter(idx);
  };

  const continueChapter = async (idx: number) => {
    if (!chapters[idx]?.content) return;
    setContinueLoading(true);
    try {
      const data = await callWrite<Record<string, string | undefined>>({ action: "continue", bookTitle: title, chapterTitle: chapters[idx].title, existingContent: chapters[idx].content, instruction: continueInstruction, style: writingStyle, language, bible: novelBible });
      if (data.continuation) {
        const continuation = data.continuation;
        // Ajout au texte actuel (pas à celui d'avant l'appel) : ce qui a été tapé pendant la génération est gardé.
        if (currentBookId) saveChapterVersion(currentBookId, idx, chapters[idx].content, "Avant continuation");
        setChapters(prev => prev.map((c, i) => i === idx ? { ...c, content: c.content + "\n\n" + continuation } : c));
      }
    } catch (e) { alert(`Continuation impossible : ${errorMessage(e)}`); }
    setContinueLoading(false);
    setContinueIdx(null);
    setContinueInstruction("");
  };

  const runDialogue = async () => {
    if (!dialogueParagraph || !dialogueInstruction) return;
    setDialogueLoading(true);
    try {
      const data = await callWrite<Record<string, string | undefined>>({ action: "dialogue", bookTitle: title, paragraph: dialogueParagraph, instruction: dialogueInstruction });
      if (data.result && dialogueIdx !== null) {
        if (currentBookId) saveChapterVersion(currentBookId, dialogueIdx, chapters[dialogueIdx].content, "Avant dialogue IA");
        const updated = chapters[dialogueIdx].content.replace(dialogueParagraph, data.result);
        updateChapterContent(dialogueIdx, updated === chapters[dialogueIdx].content ? chapters[dialogueIdx].content + "\n\n" + data.result : updated);
        setDialogueParagraph(data.result);
      }
    } catch (e) { alert(`Dialogue IA impossible : ${errorMessage(e)}`); }
    setDialogueLoading(false);
  };

  const openVersions = (idx: number) => {
    if (!currentBookId) return;
    setVersions(getChapterVersions(currentBookId, idx));
    setVersionIdx(idx);
    setDiffIdx(null);
  };

  const restoreVersion = (v: ChapterVersion) => {
    if (versionIdx === null) return;
    if (currentBookId) saveChapterVersion(currentBookId, versionIdx, chapters[versionIdx].content, "Avant restauration");
    updateChapterContent(versionIdx, v.content);
    setVersionIdx(null);
  };

  // ?bookId=… (Bibliothèque, Tableau de bord) : rouvre le livre enregistré pour le modifier.
  // shortcut: les illustrations déjà sauvegardées ne sont pas rechargées ici (la liseuse les affiche) ; à ajouter si besoin.
  useEffect(() => {
    const id = params.get("bookId");
    const b = id ? getBook(id) : null;
    if (!b) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronise le formulaire quand l'élément choisi change
    setCurrentBookId(b.id);
    setTitle(b.title);
    setCategory(b.category);
    setAuthorName(b.authorName || "");
    setBookDescription(b.description || "");
    setNovelBible(b.bible || "");
    const loaded: Chapter[] = b.chapters.map(c => ({ title: c.title, content: c.content, part: c.part, status: c.content.trim() ? "done" : "pending" }));
    setChapters(loaded);
    setStep("done");
    // Lien « Vérifier » de la liseuse ou de la Bibliothèque : l'analyse démarre seule sur le livre déjà créé.
    // Une seule fois : en développement React lance les effets deux fois, et la seconde analyse effaçait les cases cochées.
    const check = autoCheckDone.current ? null : params.get("check");
    autoCheckDone.current = true;
    if (check === "coherence") void checkConsistency(loaded, b.title, b.id);
    if (check === "doublons") void checkDuplicates(loaded, b.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement unique à l'ouverture
  }, []);

  // ?prefill=1 (bouton « Écrire ce livre » de la page Inspiration) : toutes les cases du formulaire sont remplies.
  useEffect(() => {
    if (!params.get("prefill")) return;
    let p: StudioPrefill | null = null;
    try { p = parseStudioPrefill(JSON.parse(sessionStorage.getItem(PREFILL_KEY) || "null")); } catch { p = null; }
    if (!p) return;
    const fiction = isFictionCategory(p.category);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique du sessionStorage, absent au rendu serveur
    setTitle(p.title);
    setCategory(p.category);
    setDescription(p.description);
    setCategorySubStyles(p.subStyles);
    if (!fiction && !p.category.includes("Poési") && p.subStyles[0]) setWritingStyle(p.subStyles[0]);
    setStyleBrief(p.styleBrief);
    setCategoryFocus(p.categoryFocus);
    if (p.genre) setNovelGenre(p.genre);
    setNovelUniverse(p.universe);
    if (p.characters.length) setNovelCharacters(p.characters);
    setNovelTwists(p.twists);
    setStructureId(p.structureId);
    setChapterCount(p.chapterCount);
    setPartCount(p.partCount);
    setTwistCount(p.twistCount);
    setThemes(p.themes);
    setScenario(p.scenario);
    if (p.styleId) setSelectedStyleId(p.styleId);
    const kids = p.category.includes("enfant") && !p.category.includes("coloriage");
    setWithImages(p.category.includes("coloriage") || kids);
    setImageStyle(p.category.includes("coloriage") ? "traits-epais" : kids ? "aquarelle" : "enigme-simple");
    setShowAdvanced(true); // tout ce qui a été rempli est visible
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement unique à l'ouverture
  }, []);

  const generateBooktok = async () => {
    setBooktokLoading(true);
    setShowBooktok(true);
    try {
      const data = await callWrite<Record<string, string | undefined>>({ action: "booktok", bookTitle: title, category, description: description || bookDescription });
      setBooktokContent(data.booktok || "");
    } catch (e) { setBooktokContent(`Erreur : ${errorMessage(e)}`); }
    setBooktokLoading(false);
  };

  const generateNewsletter = async (idx: number) => {
    setNewsletterLoading(true);
    setNewsletterIdx(idx);
    setNewsletterContent("");
    try {
      const data = await callWrite<Record<string, string | undefined>>({ action: "newsletter", bookTitle: title, chapterTitle: chapters[idx].title, chapterContent: chapters[idx].content });
      setNewsletterContent(data.newsletter || "");
    } catch (e) { setNewsletterContent(`Erreur : ${errorMessage(e)}`); }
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
      const data = await callWrite<Record<string, string | undefined>>({ action: "improve", text: assistedText });
      setAssistedText(data.improved || assistedText);
    } catch (e) { alert(`Amélioration impossible : ${errorMessage(e)}`); }
    setGenerating(false);
  };

  const generateDescription = async () => {
    if (!title) return;
    setGeneratingDesc(true);
    const preview = chapters.slice(0, 4).map(c => c.title).join(", ");
    try {
      const data = await callWrite<Record<string, string | undefined>>({ action: "description", title, category, chaptersPreview: preview });
      setBookDescription(data.description || "");
      setShowDescription(true);
      const savedBook = currentBookId ? getBook(currentBookId) : null;
      if (savedBook && data.description) saveBook({ ...savedBook, description: data.description, updatedAt: new Date().toISOString() });
    } catch (e) { alert(`Description impossible : ${errorMessage(e)}`); }
    setGeneratingDesc(false);
  };

  const inputClass = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none focus:border-purple-500/50";
  const selectClass = "w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:border-purple-500/50";


  return {
    ...analysis,
    params,
    router,
    mode,
    setMode,
    title,
    setTitle,
    authorName,
    setAuthorName,
    category,
    setCategory,
    description,
    setDescription,
    chapters,
    setChapters,
    generating,
    setGenerating,
    step,
    setStep,
    assistedText,
    setAssistedText,
    editingChapter,
    setEditingChapter,
    currentBookId,
    setCurrentBookId,
    saved,
    setSaved,
    writingStyle,
    setWritingStyle,
    regenIdx,
    setRegenIdx,
    bookDescription,
    setBookDescription,
    generatingDesc,
    setGeneratingDesc,
    showDescription,
    setShowDescription,
    language,
    setLanguage,
    wordTarget,
    setWordTarget,
    continueIdx,
    setContinueIdx,
    continueInstruction,
    setContinueInstruction,
    continueLoading,
    setContinueLoading,
    dialogueIdx,
    setDialogueIdx,
    dialogueParagraph,
    setDialogueParagraph,
    dialogueInstruction,
    setDialogueInstruction,
    dialogueLoading,
    setDialogueLoading,
    versionIdx,
    diffIdx,
    setDiffIdx,
    setVersionIdx,
    versions,
    setVersions,
    autoCheckDone,
    stopRef,
    stopNow,
    pausing,
    setPausing,
    oneByOne,
    checkEach,
    setCheckEach,
    checking,
    setOneByOne,
    writeError,
    setWriteError,
    booktokContent,
    setBooktokContent,
    booktokLoading,
    setBooktokLoading,
    showBooktok,
    setShowBooktok,
    newsletterIdx,
    setNewsletterIdx,
    newsletterContent,
    setNewsletterContent,
    newsletterLoading,
    setNewsletterLoading,
    savedStyles,
    setSavedStyles,
    selectedStyleId,
    setSelectedStyleId,
    textareaRef,
    selectedStyle,
    selectedStyleDescription,
    selectedStyleExcerpts,
    categoryFocus,
    setCategoryFocus,
    categorySubStyles,
    setCategorySubStyles,
    styleBrief,
    setStyleBrief,
    scenario,
    setScenario,
    showAdvanced,
    setShowAdvanced,
    themes,
    setThemes,
    structureId,
    setStructureId,
    chapterCount,
    setChapterCount,
    partCount,
    setPartCount,
    twistCount,
    setTwistCount,
    withImages,
    setWithImages,
    imageStyle,
    setImageStyle,
    isPoem,
    isKids,
    isRiddle,
    isColoring,
    isNovel,
    isIllustrated,
    novelCharacters,
    setNovelCharacters,
    novelTwists,
    setNovelTwists,
    novelUniverse,
    setNovelUniverse,
    novelGenre,
    setNovelGenre,
    novelBible,
    setNovelBible,
    addNovelChar,
    removeNovelChar,
    updateNovelChar,
    addNovelTwist,
    removeNovelTwist,
    updateNovelTwist,
    fetchIllustration,
    generatePlan,
    writeChapters,
    saveCurrentBook,
    updateChapterContent,
    regenerateChapter,
    continueChapter,
    runDialogue,
    openVersions,
    restoreVersion,
    generateBooktok,
    generateNewsletter,
    moveChapter,
    improveText,
    generateDescription,
    inputClass,
    selectClass,
  };
}

export type Studio = ReturnType<typeof useStudio>;
