// Affiche un texte brut de l'IA en blocs visuels (sections, cartes numérotées, puces, champs) au lieu d'un bloc de texte.
import { parseRichText, type RichBlock } from "@/lib/richText";

type Props = { text: string; accent?: string };

function Blocks({ blocks, accent }: { blocks: RichBlock[]; accent: string }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading":
            return <h4 key={i} className={`text-xs font-semibold uppercase tracking-wider ${accent} pt-3 first:pt-0`}>{b.text}</h4>;
          case "item":
            return (
              <div key={i} className="flex gap-3 bg-white/[0.03] border border-white/[0.06] rounded-xl p-3">
                <span className="w-6 h-6 rounded-lg bg-white/10 text-white/80 text-xs font-bold flex items-center justify-center shrink-0">{b.num}</span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  {b.title && <p className="text-white font-medium text-sm leading-snug">{b.title}</p>}
                  {b.body.length > 0 && <div className="space-y-1.5"><Blocks blocks={b.body} accent={accent} /></div>}
                </div>
              </div>
            );
          case "bullets":
            return (
              <ul key={i} className="space-y-1">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-2 text-white/70 text-sm leading-relaxed">
                    <span className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 bg-current ${accent}`} aria-hidden />
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
            );
          case "table":
            return (
              <div key={i} className="overflow-x-auto rounded-xl border border-white/[0.08]">
                <table className="w-full text-xs text-left">
                  {b.head.length > 0 && (
                    <thead className="bg-white/[0.05]">
                      <tr>{b.head.map((h, j) => <th key={j} scope="col" className={`px-3 py-2 font-semibold ${accent}`}>{h}</th>)}</tr>
                    </thead>
                  )}
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="border-t border-white/[0.06] align-top">
                        {r.map((c, k) => <td key={k} className={`px-3 py-2 ${k === 0 ? "text-white/85 font-medium" : "text-white/65"}`}>{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "field":
            return (
              <p key={i} className="text-sm leading-relaxed">
                <span className={`font-medium ${accent}`}>{b.label} : </span>
                <span className="text-white/70">{b.value}</span>
              </p>
            );
          default:
            return <p key={i} className="text-white/70 text-sm leading-relaxed">{b.text}</p>;
        }
      })}
    </>
  );
}

export default function RichText({ text, accent = "text-amber-300/90" }: Props) {
  return <div className="space-y-2.5"><Blocks blocks={parseRichText(text)} accent={accent} /></div>;
}
