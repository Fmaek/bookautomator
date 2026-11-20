"use client";
import { Suspense, useState, type ComponentType } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";

export interface ToolTab { id: string; label: string; Component: ComponentType }

/**
 * Regroupe plusieurs outils d'un même besoin dans une seule page, un onglet par outil.
 * L'onglet actif est dans l'URL (?tab=…) : les anciens liens redirigés tombent sur le bon outil.
 * Les onglets déjà ouverts restent montés (masqués) pour ne pas perdre un résultat généré.
 */
function TabsInner({ tabs }: { tabs: ToolTab[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const active = tabs.find(t => t.id === params.get("tab"))?.id ?? tabs[0].id;
  const [visited, setVisited] = useState<string[]>([active]);
  const shown = visited.includes(active) ? visited : [...visited, active];

  const select = (id: string) => {
    if (!visited.includes(id)) setVisited([...shown, id]);
    router.replace(`${path}?tab=${id}`, { scroll: false });
  };

  return (
    <>
      <div role="tablist" className="px-4 md:px-8 pt-4 md:pt-6 flex flex-wrap gap-2">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={t.id === active} onClick={() => select(t.id)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-all border ${t.id === active ? "bg-purple-500/20 border-purple-500/40 text-purple-200" : "border-white/[0.06] text-white/45 hover:text-white hover:border-white/15"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.filter(t => shown.includes(t.id)).map(({ id, Component }) => (
        <div key={id} role="tabpanel" hidden={id !== active}><Component /></div>
      ))}
    </>
  );
}

export default function ToolTabs({ tabs }: { tabs: ToolTab[] }) {
  return <Suspense fallback={<p className="p-8 text-white/30 text-sm">Chargement…</p>}><TabsInner tabs={tabs} /></Suspense>;
}
