"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import AiQuota from "./AiQuota";
import {
  LayoutDashboard, BookOpen, Image, CheckSquare, Send, Library, Zap,
  Megaphone, Video, DollarSign, Fingerprint, Search, Headphones,
  Languages, GraduationCap, UserCircle, Palette, Drama, Network, Mic,
  Activity, BookMarked, Menu, X, Lightbulb, LibraryBig, Clapperboard, LogOut
} from "lucide-react";

// Menu regroupé : une entrée par besoin. Les outils voisins sont des onglets dans leur page
// (Marketing, Marché, Ventes) — les anciennes adresses redirigent (voir next.config.ts).
const SECTIONS = [
  {
    label: "Mes livres",
    items: [
      { href: "/",         icon: LayoutDashboard, label: "Tableau de bord" },
      { href: "/library",  icon: Library,       label: "Ma Bibliothèque" },
    ],
  },
  {
    label: "Écriture",
    items: [
      { href: "/studio",   icon: BookOpen,      label: "Studio d'écriture" },
      { href: "/inspire",  icon: Lightbulb,     label: "Inspiration" },
      { href: "/discover", icon: LibraryBig,    label: "Bibliothèque mondiale" },
      { href: "/tone",     icon: Fingerprint,   label: "Cloner un style" },
      { href: "/persona",  icon: Drama,         label: "Persona d'auteur" },
    ],
  },
  {
    label: "Relecture",
    items: [
      { href: "/arc",       icon: Activity,     label: "Arc émotionnel" },
      { href: "/readage",   icon: BookMarked,   label: "Niveau de lecture" },
      { href: "/checklist", icon: CheckSquare,  label: "Contrôle qualité" },
    ],
  },
  {
    label: "Design & publication",
    items: [
      { href: "/cover",     icon: Image,        label: "Couvertures" },
      { href: "/brandkit",  icon: Palette,      label: "Brand Kit" },
      { href: "/translate", icon: Languages,    label: "Traduction" },
      { href: "/publish",   icon: Send,         label: "Publier" },
    ],
  },
  {
    label: "Promotion & ventes",
    items: [
      { href: "/marketing", icon: Megaphone,    label: "Marketing" },
      { href: "/autopost",  icon: Video,        label: "Studio social" },
      { href: "/avatar",    icon: UserCircle,   label: "Lecteur idéal" },
      { href: "/research",  icon: Search,       label: "Marché & tendances" },
      { href: "/sales",     icon: DollarSign,   label: "Ventes & argent" },
    ],
  },
  {
    label: "Contenu dérivé",
    items: [
      { href: "/audiobook", icon: Headphones,   label: "Livre audio" },
      { href: "/animate",   icon: Clapperboard, label: "Livre animé" },
      { href: "/podcast",   icon: Mic,          label: "Podcast" },
      { href: "/course",    icon: GraduationCap, label: "Livre → formation" },
      { href: "/ip",        icon: Network,      label: "Déclinaisons (IP)" },
    ],
  },
];

export default function Sidebar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const [authEnabled, setAuthEnabled] = useState(false); // « Se déconnecter » seulement si un mot de passe protège l'appli (APP_PASSWORD)
  useEffect(() => {
    fetch("/api/auth/status").then(r => r.json()).then(d => setAuthEnabled(d.enabled === true)).catch(() => {});
  }, []);
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  };

  const navContent = (
    <>
      <div className="p-5 border-b border-white/5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center shrink-0">
            <Zap size={18} className="text-white" />
          </div>
          <div>
            <h1 className="font-bold text-white text-sm">BookAutomator</h1>
            <p className="text-xs text-white/40">IA · Écriture · Publication</p>
          </div>
        </div>
        <button onClick={() => setOpen(false)} className="md:hidden p-1.5 text-white/40 hover:text-white">
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 p-3 overflow-y-auto space-y-4">
        {SECTIONS.map(section => (
          <div key={section.label}>
            <p className="text-white/25 text-xs font-semibold uppercase tracking-wider px-3 mb-1">{section.label}</p>
            <div className="space-y-0.5">
              {section.items.map(({ href, icon: Icon, label }) => {
                const active = path === href;
                return (
                  <Link key={href} href={href} onClick={() => setOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all duration-150 ${
                      active
                        ? "bg-purple-500/20 text-purple-300 border border-purple-500/30"
                        : "text-white/45 hover:text-white hover:bg-white/5 border border-transparent"
                    }`}>
                    <Icon size={14} className="shrink-0" />
                    <span className="truncate">{label}</span>
                    {active && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-purple-400 shrink-0" />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-white/5">
        <AiQuota />
        {authEnabled && (
          <button onClick={logout} className="mt-2 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs text-white/45 hover:text-white hover:bg-white/5 border border-white/[0.06]">
            <LogOut size={13} /> Se déconnecter
          </button>
        )}
      </div>
    </>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-40 flex items-center gap-3 px-4 py-3 bg-[#0a0a0a]/95 backdrop-blur-xl border-b border-white/5">
        <button onClick={() => setOpen(true)} className="p-2 text-white/60 hover:text-white transition-colors">
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center">
            <Zap size={13} className="text-white" />
          </div>
          <span className="font-bold text-white text-sm">BookAutomator</span>
        </div>
      </div>

      {/* Mobile overlay */}
      {open && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)} />
      )}

      {/* Mobile drawer */}
      <aside className={`md:hidden fixed inset-y-0 left-0 z-50 w-72 flex flex-col border-r border-white/5 bg-[#0d0d14] transition-transform duration-300 ease-in-out ${open ? "translate-x-0" : "-translate-x-full"}`}>
        {navContent}
      </aside>

      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-64 h-screen flex-col border-r border-white/5 bg-white/[0.02] backdrop-blur-xl shrink-0">
        {navContent}
      </aside>
    </>
  );
}
