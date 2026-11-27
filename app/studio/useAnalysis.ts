"use client";
// Analyses du Studio : cohérence (livre entier ou chapitre qui vient d'être écrit), correctifs avec avant/après
// et annulation, doublons. Appelé par useStudio ; ses valeurs sont réexportées dans `Studio`.
import { useState } from "react";
import { saveBook, getBook, saveChapterVersion } from "@/lib/books";
import { sameIssue } from "@/lib/issues";
import { paragraphDiff, type ParagraphChange } from "@/lib/paragraphEdits";
import { callWrite, errorMessage } from "@/lib/api";
import type { ConsistencyIssue, Chapter } from "./shared";

/** Correctifs appliqués à un chapitre, gardés pour l'avant/après et le bouton « Annuler ». */
export interface AppliedFix { chapter: number; before: string; after: string; changes: ParagraphChange[]; resolvedAt: string }

interface Deps {
  chapters: Chapter[];
  setChapters: React.Dispatch<React.SetStateAction<Chapter[]>>;
  title: string;
  currentBookId: string | null;
}

export function useAnalysis({ chapters, setChapters, title, currentBookId }: Deps) {
  const [consistencyResult, setConsistencyResult] = useState("");
  const [consistencyLoading, setConsistencyLoading] = useState(false);
  const [showConsistency, setShowConsistency] = useState(false);
  const [consistencyIssues, setConsistencyIssues] = useState<ConsistencyIssue[]>([]);
  const [selectedFixes, setSelectedFixes] = useState<number[]>([]);
  const [applyingFixes, setApplyingFixes] = useState(false);
  const [fixReport, setFixReport] = useState("");
  const [duplicatesResult, setDuplicatesResult] = useState("");
  const [duplicatesLoading, setDuplicatesLoading] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [appliedFixes, setAppliedFixes] = useState<AppliedFix[]>([]);
  // Problèmes trouvés pendant l'écriture, par numéro de chapitre (1 = premier) : affichés sur la carte du chapitre.
  const [chapterIssues, setChapterIssues] = useState<Record<number, ConsistencyIssue[]>>({});

  // `list`/`bookTitle` : permettent de lancer l'analyse juste après le chargement d'un livre existant (?check=).
  const checkConsistency = async (list: Chapter[] = chapters, bookTitle = title, bookId = currentBookId) => {
    if (list.length < 2) return;
    setConsistencyLoading(true);
    setShowConsistency(true);
    setConsistencyIssues([]);
    setSelectedFixes([]);
    setFixReport("");
    try {
      // Problèmes déjà corrigés : l'IA est prévenue, et ce qu'elle remonterait quand même (reformulé) est écarté.
      const resolved = (bookId ? getBook(bookId)?.resolvedIssues : undefined) || [];
      const data = await callWrite<{ score: number | null; summary: string; issues: ConsistencyIssue[] }>(
        { action: "consistency", bookTitle, chapters: list.map(c => ({ title: c.title, content: c.content })),
          resolved: resolved.map(r => `Chapitre ${r.chapter} : ${r.problem}`) });
      const issues = data.issues.filter(i => !resolved.some(r => sameIssue(r, i)));
      const hidden = data.issues.length - issues.length;
      setConsistencyResult(`${data.score !== null ? `Cohérence : ${data.score}/10. ` : ""}${data.summary || ""}${issues.length ? "" : "\nAucun problème détecté."}${hidden ? `\n${hidden} problème(s) déjà corrigé(s) masqué(s).` : ""}`);
      setConsistencyIssues(issues);
      setSelectedFixes(issues.filter(i => i.chapter !== null).map(i => i.id));
    } catch (e) { setConsistencyResult(`Analyse impossible : ${errorMessage(e)}`); }
    setConsistencyLoading(false);
  };

  /** Réécrit chaque chapitre concerné en n'appliquant que les correctifs cochés. */
  const applySelectedFixes = async () => {
    const chosen = consistencyIssues.filter(i => selectedFixes.includes(i.id) && i.chapter !== null);
    const byChapter = new Map<number, string[]>();
    // Le problème constaté accompagne le correctif : seul, le correctif était souvent ignoré sur un long chapitre.
    chosen.forEach(i => byChapter.set(i.chapter! - 1, [...(byChapter.get(i.chapter! - 1) || []), `Problème : ${i.problem} → Correction : ${i.fix}`]));
    setApplyingFixes(true);
    setFixReport("");
    const changed: string[] = [];
    const unchanged: number[] = [];
    const failures: string[] = [];
    const at = new Date().toISOString();
    const applied: AppliedFix[] = [];
    for (const [idx, fixes] of byChapter) {
      const ch = chapters[idx];
      if (!ch?.content) continue;
      try {
        const data = await callWrite<{ content: string }>({ action: "apply_fixes", bookTitle: title, chapterTitle: ch.title, content: ch.content, fixes });
        const before = new Set(ch.content.split(/\n\s*\n/).map(p => p.trim()));
        const modified = data.content.split(/\n\s*\n/).filter(p => !before.has(p.trim())).length;
        if (!modified) { unchanged.push(idx + 1); continue; }
        if (currentBookId) saveChapterVersion(currentBookId, idx, ch.content, "Avant correction de cohérence");
        setChapters(prev => prev.map((c, i) => i === idx ? { ...c, content: data.content } : c));
        const saved = currentBookId ? getBook(currentBookId) : null;
        if (saved?.chapters[idx]) saveBook({ ...saved, chapters: saved.chapters.map((c, i) => i === idx ? { ...c, content: data.content } : c), updatedAt: new Date().toISOString() });
        changed.push(`chapitre ${idx + 1} : ${modified} paragraphe${modified > 1 ? "s" : ""} modifié${modified > 1 ? "s" : ""}`);
        applied.push({ chapter: idx + 1, before: ch.content, after: data.content, changes: paragraphDiff(ch.content, data.content), resolvedAt: at });
      } catch (e) {
        failures.push(`chapitre ${idx + 1} (${errorMessage(e)})`);
      }
    }
    setApplyingFixes(false);
    // Seuls les correctifs réellement appliqués quittent la liste ; les autres restent cochables pour réessayer.
    const okChapters = new Set(changed.map(c => Number(/\d+/.exec(c)![0])));
    const fixedIds = chosen.filter(i => okChapters.has(i.chapter!)).map(i => i.id);
    // Mémorisés dans le livre : la prochaine analyse ne les remontrera plus.
    const saved = currentBookId ? getBook(currentBookId) : null;
    if (saved && fixedIds.length) {
      const done = chosen.filter(i => fixedIds.includes(i.id)).map(i => ({ chapter: i.chapter!, problem: i.problem, at }));
      saveBook({ ...saved, resolvedIssues: [...(saved.resolvedIssues || []), ...done].slice(-100) });
    }
    setConsistencyIssues(prev => prev.filter(i => !fixedIds.includes(i.id)));
    setSelectedFixes(prev => prev.filter(id => !fixedIds.includes(id)));
    setAppliedFixes(prev => [...applied, ...prev.filter(f => !applied.some(a => a.chapter === f.chapter))]);
    // Les alertes d'écriture de ces chapitres sont traitées.
    setChapterIssues(prev => Object.fromEntries(Object.entries(prev).filter(([n]) => !okChapters.has(Number(n)))));
    setFixReport([
      changed.length ? `✓ ${changed.join(" · ")}. Avant/après ci-dessous, avec « Annuler ».` : "",
      unchanged.length ? `Aucun changement fait par l'IA pour le chapitre ${unchanged.join(", ")} : réessaie.` : "",
      failures.length ? `Échec : ${failures.join(", ")}.` : "",
    ].filter(Boolean).join(" "));
  };

  /** Annule les correctifs d'un chapitre : texte d'avant rétabli, et les problèmes redeviennent signalables. */
  const undoFix = (chapterNo: number) => {
    const fix = appliedFixes.find(f => f.chapter === chapterNo);
    if (!fix) return;
    const idx = chapterNo - 1;
    if (currentBookId) saveChapterVersion(currentBookId, idx, fix.after, "Correction annulée");
    setChapters(prev => prev.map((c, i) => (i === idx ? { ...c, content: fix.before } : c)));
    const saved = currentBookId ? getBook(currentBookId) : null;
    if (saved?.chapters[idx]) {
      saveBook({
        ...saved,
        chapters: saved.chapters.map((c, i) => (i === idx ? { ...c, content: fix.before } : c)),
        resolvedIssues: (saved.resolvedIssues || []).filter(r => !(r.chapter === chapterNo && r.at === fix.resolvedAt)),
        updatedAt: new Date().toISOString(),
      });
    }
    setAppliedFixes(prev => prev.filter(f => f.chapter !== chapterNo));
    setFixReport(`Chapitre ${chapterNo} : correction annulée, texte d'avant rétabli.`);
  };

  /**
   * Vérifie un chapitre qui vient d'être écrit, contre la mémoire des précédents (un appel léger).
   * Ne bloque jamais l'écriture : en cas d'erreur, le chapitre n'est simplement pas signalé.
   */
  const checkNewChapter = async (index: number, list: Chapter[], memory: string): Promise<number> => {
    try {
      const resolved = (currentBookId ? getBook(currentBookId)?.resolvedIssues : undefined) || [];
      const data = await callWrite<{ issues: ConsistencyIssue[] }>({
        action: "consistency", bookTitle: title, focus: index + 1, memory,
        chapters: list.map((c, i) => ({ title: c.title, content: i === index ? c.content : "" })),
        resolved: resolved.map(r => `Chapitre ${r.chapter} : ${r.problem}`),
      });
      const issues = data.issues.filter(i => i.chapter === index + 1 && !resolved.some(r => sameIssue(r, i)));
      setChapterIssues(prev => {
        const next = { ...prev };
        if (issues.length) next[index + 1] = issues; else delete next[index + 1];
        return next;
      });
      return issues.length;
    } catch { return 0; }
  };

  /** Ouvre la fenêtre de cohérence sur les problèmes trouvés pendant l'écriture d'un chapitre. */
  const openChapterIssues = (chapterNo: number) => {
    const issues = (chapterIssues[chapterNo] || []).map((i, k) => ({ ...i, id: k }));
    setConsistencyResult(`Chapitre ${chapterNo} vérifié pendant l'écriture : ${issues.length} point(s) à revoir.`);
    setConsistencyIssues(issues);
    setSelectedFixes(issues.map(i => i.id));
    setFixReport("");
    setShowConsistency(true);
  };

  const checkDuplicates = async (list: Chapter[] = chapters, bookTitle = title) => {
    const fullText = list.map(c => c.content).join("\n\n");
    if (!fullText.trim()) return;
    setDuplicatesLoading(true);
    setShowDuplicates(true);
    try {
      const data = await callWrite<Record<string, string | undefined>>({ action: "duplicates", bookTitle, content: fullText });
      setDuplicatesResult(data.duplicates || "");
    } catch (e) { setDuplicatesResult(`Erreur lors de l'analyse : ${errorMessage(e)}`); }
    setDuplicatesLoading(false);
  };

  return {
    consistencyResult,
    setConsistencyResult,
    consistencyLoading,
    setConsistencyLoading,
    showConsistency,
    setShowConsistency,
    consistencyIssues,
    setConsistencyIssues,
    selectedFixes,
    setSelectedFixes,
    applyingFixes,
    setApplyingFixes,
    fixReport,
    setFixReport,
    duplicatesResult,
    setDuplicatesResult,
    duplicatesLoading,
    setDuplicatesLoading,
    showDuplicates,
    setShowDuplicates,
    appliedFixes, setAppliedFixes, chapterIssues, setChapterIssues,
    checkConsistency, applySelectedFixes, checkDuplicates, undoFix, checkNewChapter, openChapterIssues,
  };
}
