"use client";

import { useState } from "react";
import { Lock } from "lucide-react";

// N'accepte qu'un chemin interne, pour ne pas servir de redirection ouverte.
function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get("next") || "/";
  if (!next.startsWith("/")) return "/";
  // Résolu comme le ferait le navigateur (« /\t/site.com », « /\\site.com »… deviennent un autre domaine) : même origine seulement.
  try {
    const url = new URL(next, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/";
  } catch { return "/"; }
}

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
      window.location.replace(safeNext());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Connexion impossible.");
      setLoading(false);
    }
  };

  // Recouvre la barre latérale du layout racine : rien n'est accessible avant connexion.
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0a0a] px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.03] p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-purple-500/15 p-2.5"><Lock className="h-5 w-5 text-purple-400" /></div>
          <div>
            <h1 className="text-xl font-bold gradient-text">BookAutomator</h1>
            <p className="text-sm text-white/50">Accès protégé par mot de passe</p>
          </div>
        </div>
        <label className="block space-y-2">
          <span className="text-sm text-white/70">Mot de passe</span>
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-white outline-none focus:border-purple-500"
          />
        </label>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={loading || !password}
          className="w-full rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 py-2.5 font-semibold text-white disabled:opacity-50"
        >
          {loading ? "Connexion…" : "Se connecter"}
        </button>
      </form>
    </div>
  );
}
