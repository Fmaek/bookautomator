"use client";
import { useState, useEffect } from "react";
import { Loader2, Download, Sparkles, ChevronRight, CheckCircle } from "lucide-react";
import { callWrite, errorMessage } from "@/lib/api";
import RichText from "@/components/RichText";
import CopyButton from "@/components/CopyButton";
import { useBooks } from "@/lib/useBooks";

const PLATFORMS = ["Instagram", "Facebook", "TikTok", "LinkedIn", "Twitter/X", "Pinterest"];
const CONTENT_TYPES = [
  { emoji: "📸", label: "Post image" },
  { emoji: "🎥", label: "Reel/Vidéo" },
  { emoji: "📖", label: "Extrait livre" },
  { emoji: "🎙️", label: "Podcast" },
  { emoji: "📧", label: "Newsletter" },
  { emoji: "🎁", label: "Offre spéciale" },
];

interface CalendarDay {
  day: number;
  phase: "pre" | "launch" | "post" | "long";
  platform: string;
  type: string;
  idea: string;
  done: boolean;
}

function parseCalendarText(text: string): CalendarDay[] {
  const days: CalendarDay[] = [];
  const lines = text.split("\n").filter(l => l.trim());
  for (const line of lines) {
    // Tableau markdown : on retire les « | » de bord, puis on ignore l'en-tête et la ligne « --- ».
    const parts = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(p => p.trim());
    if (parts.length >= 4 && /\d/.test(parts[0])) {
      const parsed = parseInt(parts[0].replace(/[^\d-]/g, ""), 10);
      const dayNum = Number.isNaN(parsed) ? days.length + 1 : parsed; // « J0 » vaut 0, pas « absent »
      days.push({
        day: dayNum,
        phase: dayNum < 0 ? "pre" : dayNum === 0 ? "launch" : dayNum <= 7 ? "post" : "long",
        platform: parts[2] || "Instagram",
        type: parts[3] || "Post",
        idea: parts[4] || parts[3] || "",
        done: false,
      });
    }
  }
  return days.length > 0 ? days : [];
}

const phaseColors: Record<string, string> = {
  pre: "bg-amber-500/20 border-amber-500/30 text-amber-300",
  launch: "bg-purple-500/20 border-purple-500/30 text-purple-300",
  post: "bg-emerald-500/20 border-emerald-500/30 text-emerald-300",
  long: "bg-blue-500/20 border-blue-500/30 text-blue-300",
};
const phaseLabels: Record<string, string> = {
  pre: "Pré-lancement",
  launch: "LANCEMENT",
  post: "Post-lancement",
  long: "Long terme",
};

const storeKey = (bookId: string) => `bookautomator_calendar_${bookId || "sans-livre"}`;

export default function CalendarTool() {
  const books = useBooks();
  const [selectedBook, setSelectedBook] = useState("");
  const [launchDate, setLaunchDate] = useState("");
  const [platforms, setPlatforms] = useState<string[]>(["Instagram", "Facebook", "TikTok"]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rawCalendar, setRawCalendar] = useState("");
  const [parsedDays, setParsedDays] = useState<CalendarDay[]>([]);
  const [view, setView] = useState<"table" | "grid">("grid");
  const [doneDays, setDoneDays] = useState<Set<number>>(new Set());

  const selectedBookData = books.find(b => b.id === selectedBook);


  // Le calendrier généré et les jours cochés sont gardés par livre (localStorage).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(selectedBook)) || "null") as { raw: string; done: number[] } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture initiale après montage (localStorage, URL ou serveur local, absents au rendu serveur)
      setRawCalendar(saved?.raw || "");
      setParsedDays(parseCalendarText(saved?.raw || ""));
      setDoneDays(new Set(saved?.done || []));
    } catch { /* stockage illisible : calendrier vide */ }
  }, [selectedBook]);

  const persist = (raw: string, done: Set<number>) => {
    try { localStorage.setItem(storeKey(selectedBook), JSON.stringify({ raw, done: [...done] })); } catch { /* quota plein : non bloquant */ }
  };

  const generate = async () => {
    if (!selectedBookData || platforms.length === 0) return;
    setLoading(true);
    setError("");
    try {
      const data = await callWrite<{ calendar?: string }>({
        action: "promo_calendar",
        bookTitle: selectedBookData.title,
        launchDate,
        authorName: selectedBookData.authorName || "",
        platforms: platforms.join(", "),
        contentTypes: CONTENT_TYPES.map(c => c.label).join(", "),
      });
      setRawCalendar(data.calendar || "");
      setParsedDays(parseCalendarText(data.calendar || ""));
      setDoneDays(new Set());
      persist(data.calendar || "", new Set());
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  };

  const togglePlatform = (p: string) => {
    setPlatforms(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]);
  };

  const exportCSV = () => {
    const csv = ["Jour,Phase,Plateforme,Type,Idée", ...parsedDays.map(d =>
      `${d.day},${phaseLabels[d.phase]},"${d.platform.replace(/"/g, '""')}","${d.type.replace(/"/g, '""')}","${d.idea.replace(/"/g, '""')}"`)].join("\n");
    // BOM : sans lui, Excel affiche mal les accents.
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url;
    a.download = `calendrier-${selectedBookData?.title || "livre"}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const ic = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none focus:border-purple-500/50";

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">Calendrier de Promotion</h1>
        <p className="text-white/50">30 jours de contenu IA — du pré-lancement au long terme</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 mb-8">
        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6 space-y-4">
          <h2 className="text-white font-semibold">Configuration</h2>

          <div>
            <label htmlFor="cal-book" className="text-white/60 text-sm mb-2 block">Livre</label>
            <select id="cal-book" value={selectedBook} disabled={loading} onChange={e => setSelectedBook(e.target.value)}
              className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none">
              <option value="">Choisir un livre...</option>
              {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
          </div>

          <div>
            <label htmlFor="cal-date" className="text-white/60 text-sm mb-2 block">Date de lancement prévue</label>
            <input id="cal-date" type="date" value={launchDate} onChange={e => setLaunchDate(e.target.value)} className={ic} />
          </div>

          <div>
            <label className="text-white/60 text-sm mb-2 block">Plateformes actives</label>
            <div className="flex flex-wrap gap-2">
              {PLATFORMS.map(p => (
                <button key={p} onClick={() => togglePlatform(p)} aria-pressed={platforms.includes(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${platforms.includes(p) ? "bg-purple-500 text-white" : "bg-white/5 text-white/40 hover:text-white"}`}>
                  {p}
                </button>
              ))}
            </div>
          </div>

          {platforms.length === 0 && <p className="text-amber-300 text-xs">Choisis au moins une plateforme.</p>}
          <button onClick={generate} disabled={loading || !selectedBook || platforms.length === 0}
            className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 disabled:opacity-50 text-white rounded-xl font-medium transition-all">
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            {loading ? "Génération en cours..." : "Générer le calendrier 30 jours"}
            <ChevronRight size={16} />
          </button>
          {error && <p className="text-red-300 text-sm mt-2">{error}</p>}
        </div>

        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
          <h2 className="text-white font-semibold mb-4">Types de contenu</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {CONTENT_TYPES.map(ct => (
              <div key={ct.label} className="flex items-center gap-2 p-3 bg-white/[0.03] rounded-xl border border-white/[0.06]">
                <span className="text-xl">{ct.emoji}</span>
                <span className="text-white/60 text-sm">{ct.label}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl">
            <p className="text-purple-300 text-xs">Chaque jour aura un type de contenu, une plateforme et une idée précise à exécuter.</p>
          </div>
        </div>
      </div>

      {(parsedDays.length > 0 || rawCalendar) && (
        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-white font-semibold">Calendrier — {selectedBookData?.title || "livre"}</h2>
              <p className="text-white/40 text-sm">{parsedDays.length} jours planifiés · {doneDays.size} complétés</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setView(v => v === "grid" ? "table" : "grid")}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-lg text-xs transition-colors">
                Vue {view === "grid" ? "tableau" : "grille"}
              </button>
              <CopyButton text={rawCalendar} label="calendrier" />
              {parsedDays.length > 0 && (
                <button onClick={exportCSV}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 rounded-lg text-xs transition-colors">
                  <Download size={11} /> Export CSV
                </button>
              )}
            </div>
          </div>

          {parsedDays.length > 0 && view === "table" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-white/40 text-xs"><tr><th className="py-2 pr-3">Jour</th><th className="pr-3">Phase</th><th className="pr-3">Plateforme</th><th className="pr-3">Type</th><th>Idée</th></tr></thead>
                <tbody>
                  {parsedDays.map((d, i) => (
                    <tr key={i} className={`border-t border-white/5 ${doneDays.has(i) ? "text-white/30 line-through" : "text-white/70"}`}>
                      <td className="py-2 pr-3">J{d.day >= 0 ? "+" : ""}{d.day}</td><td className="pr-3">{phaseLabels[d.phase]}</td><td className="pr-3">{d.platform}</td><td className="pr-3">{d.type}</td><td>{d.idea}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : parsedDays.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {parsedDays.map((day, i) => (
                <button key={i} aria-pressed={doneDays.has(i)} onClick={() => {
                  const next = new Set(doneDays);
                  if (next.has(i)) next.delete(i); else next.add(i);
                  setDoneDays(next);
                  persist(rawCalendar, next);
                }}
                  className={`p-3 rounded-xl border text-left transition-all relative ${doneDays.has(i) ? "bg-emerald-500/10 border-emerald-500/30" : phaseColors[day.phase]}`}>
                  {doneDays.has(i) && <CheckCircle size={10} className="absolute top-2 right-2 text-emerald-400" />}
                  <div className="text-xs font-bold mb-1 opacity-70">J{day.day >= 0 ? "+" : ""}{day.day}</div>
                  <div className="text-xs font-medium mb-0.5 truncate">{day.platform}</div>
                  <div className="text-xs opacity-60 line-clamp-2">{day.idea || day.type}</div>
                </button>
              ))}
            </div>
          ) : (
            <RichText text={rawCalendar} />
          )}
        </div>
      )}
    </div>
  );
}

