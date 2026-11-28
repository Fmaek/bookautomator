"use client";
// Types, constantes et petits utilitaires partagés par les fichiers du Studio.
import React from "react";
import { Zap, Edit3, Layers, X } from "lucide-react";

export interface ConsistencyIssue { id: number; chapter: number | null; type: string; problem: string; fix: string }

export type Mode = "auto" | "assisted" | "hybrid";

export const MODES = [
  { id: "auto" as Mode, icon: Zap, label: "Mode Auto", desc: "Donne un titre → l'IA écrit tout", color: "from-purple-500 to-violet-600" },
  { id: "assisted" as Mode, icon: Edit3, label: "Mode Assisté", desc: "Tu écris, l'IA améliore et continue", color: "from-pink-500 to-rose-600" },
  { id: "hybrid" as Mode, icon: Layers, label: "Mode Hybride", desc: "Brief → Plan → Chapitres → Export", color: "from-cyan-500 to-blue-600" },
];

export const LANGUAGES = ["Français", "English", "Español", "Português", "Deutsch", "Italiano", "Arabic", "Wolof"];

export function readabilityScore(text: string): number {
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

export function readabilityLabel(score: number): { label: string; color: string } {
  if (score >= 70) return { label: "Très facile", color: "text-emerald-400" };
  if (score >= 55) return { label: "Facile", color: "text-green-400" };
  if (score >= 40) return { label: "Standard", color: "text-amber-400" };
  if (score >= 25) return { label: "Difficile", color: "text-orange-400" };
  return { label: "Expert", color: "text-red-400" };
}

export interface Chapter { title: string; content: string; status: "pending" | "writing" | "done"; imageUrl?: string; generatingImage?: boolean; beat?: string; part?: string; summary?: string; draft?: string /* texte en cours d'écriture, non enregistré */ }

export const countPages = (chs: { content?: string }[]) =>
  Math.round(chs.reduce((acc, c) => acc + (c.content?.split(/\s+/).filter(Boolean).length || 0), 0) / 250);


/** Fenêtre modale du Studio (au niveau du module : un composant ne doit pas être recréé à chaque rendu). */
export const Modal = ({ title: t, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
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
