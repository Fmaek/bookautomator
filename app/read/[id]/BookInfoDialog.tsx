"use client";
import { useState } from "react";
import { Plus, Trash2, X, ChevronUp, ChevronDown } from "lucide-react";

type Piece = { title: string; content: string };
export interface BookInfo { title: string; authorName: string; frontMatter: Piece[] }

interface Props {
  initial: BookInfo;
  onSave: (info: BookInfo) => void;
  onClose: () => void;
}

/** Titre, auteur et pages liminaires (préface, personnages…) modifiables après la création du livre. */
export default function BookInfoDialog({ initial, onSave, onClose }: Props) {
  const [title, setTitle] = useState(initial.title);
  const [authorName, setAuthorName] = useState(initial.authorName);
  const [pieces, setPieces] = useState<Piece[]>(initial.frontMatter);

  const setPiece = (i: number, patch: Partial<Piece>) => setPieces(ps => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i: number, d: -1 | 1) => setPieces(ps => {
    const next = [...ps];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    return next;
  });

  const field = "w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500/50";

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="info-title">
      <div className="bg-[#16141f] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <h3 id="info-title" className="text-white font-semibold text-sm">Infos du livre & pages liminaires</h3>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-lg" aria-label="Fermer"><X size={15} className="text-white/40" /></button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-white/50 text-xs space-y-1.5">Titre du livre
              <input value={title} onChange={e => setTitle(e.target.value)} className={field} />
            </label>
            <label className="text-white/50 text-xs space-y-1.5">Nom d&apos;auteur
              <input value={authorName} onChange={e => setAuthorName(e.target.value)} className={field} />
            </label>
          </div>
          <div className="space-y-3">
            <p className="text-white/60 text-xs font-semibold">Pages liminaires (préface, personnages, dédicace…)</p>
            {pieces.length === 0 && <p className="text-white/30 text-xs">Aucune page liminaire.</p>}
            {pieces.map((p, i) => (
              <div key={i} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] space-y-2">
                <div className="flex gap-2">
                  <input value={p.title} onChange={e => setPiece(i, { title: e.target.value })} aria-label={`Titre de la page ${i + 1}`} className={field} placeholder="Titre (ex : Personnages)" />
                  <button onClick={() => move(i, -1)} disabled={i === 0} className="p-2 hover:bg-white/10 rounded-lg disabled:opacity-20" aria-label="Monter"><ChevronUp size={14} className="text-white/50" /></button>
                  <button onClick={() => move(i, 1)} disabled={i === pieces.length - 1} className="p-2 hover:bg-white/10 rounded-lg disabled:opacity-20" aria-label="Descendre"><ChevronDown size={14} className="text-white/50" /></button>
                  <button onClick={() => setPieces(ps => ps.filter((_, j) => j !== i))} className="p-2 hover:bg-red-500/20 rounded-lg" aria-label={`Supprimer la page ${p.title}`}><Trash2 size={14} className="text-red-300/70" /></button>
                </div>
                <textarea value={p.content} onChange={e => setPiece(i, { content: e.target.value })} rows={5} aria-label={`Contenu de la page ${i + 1}`}
                  className={`${field} resize-y font-serif`} />
              </div>
            ))}
            <button onClick={() => setPieces(ps => [...ps, { title: "", content: "" }])}
              className="flex items-center gap-1.5 px-3 py-2 bg-white/5 hover:bg-white/10 text-white/60 rounded-xl text-xs">
              <Plus size={12} /> Ajouter une page liminaire
            </button>
          </div>
        </div>
        <div className="px-5 py-3 border-t border-white/[0.06] flex gap-2">
          <button onClick={() => onSave({ title: title.trim() || initial.title, authorName: authorName.trim(), frontMatter: pieces.filter(p => p.title.trim() || p.content.trim()) })}
            className="flex-1 py-2.5 bg-purple-500 hover:bg-purple-600 text-white rounded-xl text-sm font-medium">Enregistrer</button>
          <button onClick={onClose} className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-sm">Annuler</button>
        </div>
      </div>
    </div>
  );
}
