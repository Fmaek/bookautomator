"use client";
import { useState } from "react";
import { UserPen, X } from "lucide-react";
import { nameParts, previewRename, type RenamableBook, type RenameRule } from "@/lib/rename";

interface Props {
  book: RenamableBook;
  onApply: (rules: RenameRule[]) => void;
  onClose: () => void;
}

/** « Renommer un personnage » : aperçu des occurrences par chapitre, puis remplacement partout. */
export default function RenameDialog({ book, onApply, onClose }: Props) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // Prénom / nom seuls d'un nom composé : remplacés seulement si l'utilisateur coche.
  const [partChoice, setPartChoice] = useState<Record<string, { to?: string; on: boolean }>>({});

  const fromParts = nameParts(from);
  const toWords = to.trim().split(/\s+/);
  const parts = fromParts.map((p, i) => ({
    from: p,
    to: partChoice[p]?.to ?? (toWords.length === fromParts.length ? toWords[i] : ""),
    on: partChoice[p]?.on ?? false,
  }));
  const rules: RenameRule[] = [
    { from, to },
    ...parts.filter(p => p.on && p.to.trim()).map(p => ({ from: p.from, to: p.to })),
  ];

  const valid = from.trim() && to.trim() && from.trim() !== to.trim();
  const rows = valid ? previewRename(book, rules) : [];
  // Occurrences du prénom seul (hors nom complet), même non cochées, pour aider à choisir.
  const partCounts = valid
    ? fromParts.map(p => previewRename(book, [{ from, to }, { from: p, to: p }]).reduce((n, row) => n + row.counts[1], 0))
    : [];
  const total = rows.reduce((n, r) => n + r.total, 0);

  const field = "w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500/50";

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="rename-title">
      <div className="bg-[#16141f] border border-white/10 rounded-2xl w-full max-w-lg max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <h3 id="rename-title" className="text-white font-semibold text-sm flex items-center gap-2"><UserPen size={15} /> Renommer un personnage</h3>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-lg" aria-label="Fermer"><X size={15} className="text-white/40" /></button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-white/50 text-xs space-y-1.5">Ancien nom
              <input value={from} onChange={e => setFrom(e.target.value)} placeholder="Ex : Mamadou Diarra" className={field} autoFocus />
            </label>
            <label className="text-white/50 text-xs space-y-1.5">Nouveau nom
              <input value={to} onChange={e => setTo(e.target.value)} placeholder="Ex : Moussa Keita" className={field} />
            </label>
          </div>
          <p className="text-white/30 text-xs leading-relaxed">
            Mots entiers seulement (« Léa » ne touche pas « Léandre »), majuscules conservées (LÉA → NINA), « d&apos;Awa » / « de Bernard » accordés au nouveau nom.
          </p>

          {parts.length > 0 && valid && (
            <div className="space-y-2 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
              <p className="text-white/50 text-xs">Le nom seul apparaît aussi sans le reste du nom complet. Le remplacer ?</p>
              {parts.map((p, i) => (
                <div key={p.from} className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={p.on} id={`part-${i}`} className="accent-purple-500"
                    onChange={e => setPartChoice(c => ({ ...c, [p.from]: { ...c[p.from], on: e.target.checked } }))} />
                  <label htmlFor={`part-${i}`} className="text-white/70 w-32 truncate">« {p.from} » seul ({partCounts[i] ?? 0})</label>
                  <span className="text-white/30">→</span>
                  <input value={p.to} aria-label={`Remplacement de ${p.from} seul`}
                    onChange={e => setPartChoice(c => ({ ...c, [p.from]: { on: true, to: e.target.value } }))}
                    className="flex-1 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-white focus:outline-none" />
                </div>
              ))}
            </div>
          )}

          {valid && (
            <div>
              <p className="text-white/60 text-xs mb-2">Aperçu : <strong className="text-white">{total}</strong> occurrence(s)</p>
              {rows.length === 0 ? (
                <p className="text-white/30 text-xs">Aucune occurrence de « {from.trim()} » dans le livre.</p>
              ) : (
                <ul className="space-y-1 max-h-60 overflow-y-auto text-xs">
                  {rows.map(r => (
                    <li key={`${r.where}-${r.index}`} className="flex justify-between gap-3 px-3 py-1.5 rounded-lg bg-white/[0.03]">
                      <span className="text-white/60 truncate">{r.label}</span>
                      <span className="text-white/80 shrink-0">{r.counts.map((n, i) => (rules.length > 1 ? `${rules[i].from} : ${n}` : n)).join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <div className="px-5 py-3 border-t border-white/[0.06] flex gap-2">
          <button onClick={() => onApply(rules.filter(r => r.from.trim() && r.to.trim()))} disabled={!valid || total === 0}
            className="flex-1 py-2.5 bg-purple-500 hover:bg-purple-600 disabled:opacity-40 text-white rounded-xl text-sm font-medium">
            Remplacer partout ({total})
          </button>
          <button onClick={onClose} className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-xl text-sm">Annuler</button>
        </div>
        <p className="px-5 pb-3 text-white/25 text-[11px]">L&apos;état actuel est mémorisé : le bouton « Annuler » en haut de la liseuse le restaure.</p>
      </div>
    </div>
  );
}
