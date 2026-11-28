// Test de fumée : chaque page et les API de lecture principales répondent sans erreur serveur.
// Usage : npm run smoke            (app sur http://localhost:3001)
//         SMOKE_URL=http://… npm run smoke
// N'appelle aucune IA ni synthèse vocale : ne consomme pas de quota. Lecture seule.
const BASE = process.env.SMOKE_URL || "http://localhost:3001";

const PAGES = ["/", "/studio", "/library", "/inspire", "/discover", "/animate", "/audiobook", "/arc", "/autopost",
  "/avatar", "/brandkit", "/checklist", "/course", "/cover", "/ghost", "/ip", "/marketing", "/persona",
  "/podcast", "/publish", "/readage", "/research", "/sales", "/tone", "/translate", "/login"];
const APIS = ["/api/auth/status", "/api/llm-usage", "/api/store", "/api/pronunciations", "/api/animate/jobs",
  "/api/voice/jobs", "/api/search-books?q=hugo&type=author"];

let failed = 0;
async function check(path, json) {
  const t = Date.now();
  try {
    const res = await fetch(BASE + path, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
    const body = await res.text();
    let ok = res.status < 400;
    if (ok && json) { try { JSON.parse(body); } catch { ok = false; } }
    if (ok && !json && /Application error|Internal Server Error/.test(body)) ok = false;
    if (!ok) failed++;
    console.log(`${ok ? "OK  " : "FAIL"} ${res.status} ${String(Date.now() - t).padStart(5)} ms  ${path}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ---   ${path}  ${e instanceof Error ? e.message : e}`);
  }
}

for (const p of PAGES) await check(p, false);
for (const a of APIS) await check(a, true);
// Un livre réel s'ouvre dans la liseuse (s'il y en a un).
try {
  const store = await (await fetch(`${BASE}/api/store`)).json();
  const books = JSON.parse(store.items?.bookautomator_books || "[]");
  if (books[0]?.id) for (const p of ["read", "book"]) await check(`/${p}/${books[0].id}`, false);
} catch { /* pas de livre : rien à ouvrir */ }

console.log(failed ? `\n${failed} échec(s)` : "\nTout répond.");
process.exit(failed ? 1 : 0);
