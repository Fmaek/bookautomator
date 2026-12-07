"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import QRCode from "qrcode";
import { Download, Wand2, Layout, RefreshCw, Palette, Sparkles, BookOpen, Check, Grid3x3, QrCode } from "lucide-react";
import { getBooks, saveBook } from "@/lib/books";
import { useBooks } from "@/lib/useBooks";

const TEMPLATES = [
  { id: "bold",     name: "Impact",      c1: "#2e1065", c2: "#1e1b4b", accent: "#e879f9", text: "#ffffff" },
  { id: "warm",     name: "Chaleureux",  c1: "#7c2d12", c2: "#431407", accent: "#fb923c", text: "#ffffff" },
  { id: "clean",    name: "Corporate",   c1: "#0c2340", c2: "#0c4a6e", accent: "#38bdf8", text: "#ffffff" },
  { id: "nature",   name: "Nature",      c1: "#052e16", c2: "#14532d", accent: "#4ade80", text: "#ffffff" },
  { id: "dark",     name: "Premium",     c1: "#000000", c2: "#0f0f0f", accent: "#facc15", text: "#ffffff" },
  { id: "minimal",  name: "Minimaliste", c1: "#1f2937", c2: "#111827", accent: "#c084fc", text: "#ffffff" },
  { id: "rose",     name: "Romance",     c1: "#500724", c2: "#831843", accent: "#f9a8d4", text: "#ffffff" },
  { id: "ocean",    name: "Océan",       c1: "#082f49", c2: "#0c4a6e", accent: "#67e8f9", text: "#ffffff" },
];

const DECOS = ["cercles", "lignes", "points", "aucune"] as const;
// Styles de rendu (un seul générateur, FLUX) : le style choisi est ajouté à la description.
const AI_MODELS = [
  { id: "flux",         label: "FLUX (recommandé)", style: "" },
  { id: "flux-realism", label: "Réalisme",          style: "photorealistic, natural light, detailed" },
  { id: "flux-anime",   label: "Anime",             style: "anime illustration style, vibrant colors" },
  { id: "flux-3d",      label: "3D",                style: "3D render, soft global illumination" },
  { id: "painting",     label: "Peinture",          style: "oil painting, visible brushstrokes, painterly" },
  { id: "any-dark",     label: "Dark Premium",      style: "dark premium aesthetic, deep shadows, gold accents" },
];

const W = 512, H = 768;
// Export : KDP exige au moins 1600×2560 px (Contrôle qualité). Le dessin est refait à cette échelle, texte net.
const EXPORT_SCALE = 2560 / H; // 1707×2560

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCover(
  canvas: HTMLCanvasElement,
  title: string,
  author: string,
  subtitle: string,
  tpl: typeof TEMPLATES[0],
  deco: typeof DECOS[number],
  scale = 1
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  ctx.scale(scale, scale);

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, tpl.c1);
  bg.addColorStop(1, tpl.c2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = tpl.accent;
  ctx.lineWidth = 1.5;
  if (deco === "cercles") {
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(W * 0.78, H * 0.22, 55 + i * 42, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (deco === "lignes") {
    for (let i = -5; i < 25; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * 35);
      ctx.lineTo(W, i * 35 + 120);
      ctx.stroke();
    }
  } else if (deco === "points") {
    ctx.fillStyle = tpl.accent;
    for (let x = 20; x < W; x += 28) {
      for (let y = 20; y < H; y += 28) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();

  ctx.fillStyle = tpl.accent;
  ctx.fillRect(0, 0, W, 7);
  ctx.fillRect(0, H - 7, W, 7);
  ctx.fillRect(44, 90, 3, H - 180);

  const authorDisplay = (author || "Auteur").toUpperCase();
  ctx.font = "bold 21px Arial, Helvetica, sans-serif";
  ctx.fillStyle = tpl.accent;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(authorDisplay, 62, 76);

  const titleText = title || "Titre du Livre";
  const maxW = W - 124;
  let fs = 62;
  ctx.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
  while (ctx.measureText(titleText).width > maxW * 2.5 && fs > 26) {
    fs -= 3;
    ctx.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
  }
  const lines = wrapText(ctx, titleText, maxW);
  const lh = fs * 1.28;
  const totalTitleH = lines.length * lh;
  const titleStartY = H * 0.46 - totalTitleH / 2;
  ctx.fillStyle = "#ffffff";
  lines.forEach((l, i) => { ctx.fillText(l, 62, titleStartY + i * lh); });

  const divY = titleStartY + totalTitleH + 22;
  ctx.strokeStyle = tpl.accent;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(62, divY);
  ctx.lineTo(220, divY);
  ctx.stroke();

  if (subtitle) {
    ctx.font = `italic 19px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.58)";
    ctx.fillText(subtitle.substring(0, 50), 62, divY + 38);
  }

  const stripGrad = ctx.createLinearGradient(0, H - 110, 0, H - 7);
  stripGrad.addColorStop(0, "rgba(0,0,0,0)");
  stripGrad.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = stripGrad;
  ctx.fillRect(0, H - 110, W, 103);

  ctx.font = "bold 18px Arial, Helvetica, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.textAlign = "center";
  ctx.fillText(author || "Auteur", W / 2, H - 48);
  ctx.font = "12px Arial, Helvetica, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillText("BookAutomator", W / 2, H - 22);
}

function drawAiOverlay(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  title: string,
  author: string
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W;
  canvas.height = H;
  ctx.drawImage(img, 0, 0, W, H);

  // Bottom gradient overlay for text readability
  const grad = ctx.createLinearGradient(0, H * 0.55, 0, H);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,0.88)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Top author band
  const topGrad = ctx.createLinearGradient(0, 0, 0, 80);
  topGrad.addColorStop(0, "rgba(0,0,0,0.65)");
  topGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, W, 80);

  // Accent bar top
  ctx.fillStyle = "rgba(232,121,249,0.9)";
  ctx.fillRect(0, 0, W, 5);

  // Author top
  if (author) {
    ctx.font = "bold 18px Arial, Helvetica, sans-serif";
    ctx.fillStyle = "rgba(232,121,249,0.95)";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(author.toUpperCase(), 40, 44);
  }

  // Title — large, bottom area
  const titleText = title || "Titre du Livre";
  const maxTitleW = W - 80;
  let fs = 58;
  ctx.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
  while (ctx.measureText(titleText).width > maxTitleW * 2.2 && fs > 24) {
    fs -= 3;
    ctx.font = `bold ${fs}px Arial, Helvetica, sans-serif`;
  }
  const tLines = wrapText(ctx, titleText, maxTitleW);
  const lh = fs * 1.25;
  const totalH = tLines.length * lh;
  let ty = H - 80 - totalH;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  tLines.forEach(l => {
    ctx.fillText(l, 40, ty);
    ty += lh;
  });

  // Author bottom
  ctx.font = "16px Arial, Helvetica, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.fillText(author || "", 40, H - 42);

  // Bottom accent bar
  ctx.fillStyle = "rgba(232,121,249,0.8)";
  ctx.fillRect(0, H - 5, W, 5);
}

/** QR code en haut à droite, sur fond sombre. */
function drawQr(canvas: HTMLCanvasElement, qrImg: HTMLImageElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const padding = 12;
  const size = 70;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(W - size - padding * 2 - 2, padding, size + padding * 2, size + padding * 2);
  ctx.drawImage(qrImg, W - size - padding, padding + padding, size, size);
}

export default function CoverPage() {
  const [tab, setTab]         = useState<"canvas" | "ai">("canvas");
  const [title, setTitle]     = useState("");
  const [author, setAuthor]   = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [tpl, setTpl]         = useState(TEMPLATES[0]);
  const [templates, setTemplates] = useState(TEMPLATES);
  const [deco, setDeco]       = useState<typeof DECOS[number]>("cercles");
  const [aiPrompt, setAiPrompt]   = useState("");
  const [aiUrl, setAiUrl]         = useState("");       // blob: URL
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReady, setAiReady]     = useState(false);
  const [aiError, setAiError]     = useState("");
  const [aiModel, setAiModel]     = useState("flux");
  const books = useBooks();
  const [assignTarget, setAssignTarget] = useState("");
  const [assigned, setAssigned]   = useState(false);
  const [assignError, setAssignError] = useState("");
  const [show3D, setShow3D]       = useState(false);
  const [abVariants, setAbVariants] = useState<{ blob: string; seed: number }[]>([]);
  const [abLoading, setAbLoading] = useState(false);
  const [qrUrl, setQrUrl]         = useState("");
  const [showQr, setShowQr]       = useState(false);
  // QR gardé à part : la couverture est redessinée à chaque frappe dans le titre ou l'auteur, il doit être redessiné avec.
  const [qrData, setQrData]       = useState("");
  const canvasRef   = useRef<HTMLCanvasElement>(null);
  const aiCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const allBooks = getBooks();
    // Brand Kit enregistré : proposé en premier modèle, et son nom d'auteur sert de valeur par défaut.
    let kitAuthor = "";
    try {
      const kit = JSON.parse(localStorage.getItem("bookautomator_brandkit") || "null") as
        { primaryColor: string; accentColor: string; bgColor: string; authorName: string } | null;
      if (kit?.primaryColor) {
        const kitTpl = { id: "brandkit", name: "Mon Brand Kit", c1: kit.bgColor, c2: kit.primaryColor, accent: kit.accentColor, text: "#ffffff" };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture initiale après montage (localStorage, URL ou serveur local, absents au rendu serveur)
        setTemplates([kitTpl, ...TEMPLATES]);
        setTpl(kitTpl);
        kitAuthor = kit.authorName || "";
        setAuthor(kitAuthor);
      }
    } catch { /* kit illisible : modèles standards */ }
    // Auto-fill from URL params (e.g. navigating from Studio or Library)
    const params = new URLSearchParams(window.location.search);
    const urlTitle  = params.get("title");
    const urlBookId = params.get("bookId");
    if (urlBookId) {
      const b = allBooks.find(bk => bk.id === urlBookId);
      if (b) {
        setTitle(b.title);
        setAuthor(b.authorName || kitAuthor);
        setAssignTarget(b.id);
        setTab("ai");
        return;
      }
    }
    if (urlTitle) setTitle(decodeURIComponent(urlTitle));
  }, []);

  const redraw = useCallback(() => {
    if (canvasRef.current) drawCover(canvasRef.current, title, author, subtitle, tpl, deco);
  }, [title, author, subtitle, tpl, deco]);

  useEffect(() => { redraw(); }, [redraw]);

  // Redraw AI canvas overlay when title/author changes after image loaded
  // aiUrl is now a blob: URL (same-origin) — no crossOrigin needed
  useEffect(() => {
    if (!aiReady || !aiUrl || !aiCanvasRef.current) return;
    const img = new window.Image();
    // blob: URLs are same-origin, no crossOrigin attribute needed
    img.onload = () => {
      const c = aiCanvasRef.current;
      if (!c) return;
      drawAiOverlay(c, img, title, author);
      if (!qrData) return;
      const qr = new window.Image();
      qr.onload = () => drawQr(c, qr);
      qr.src = qrData;
    };
    img.onerror = () => { /* blob may have been revoked — ignore */ };
    img.src = aiUrl;
  }, [title, author, aiReady, aiUrl, qrData]);

  /** Couverture finale au format KDP : redessinée (modèle) ou agrandie (image IA, QR code compris). */
  const exportCanvas = (from: "canvas" | "ai") => {
    const out = document.createElement("canvas");
    if (from === "canvas") { drawCover(out, title, author, subtitle, tpl, deco, EXPORT_SCALE); return out; }
    const src = aiCanvasRef.current;
    const ctx = out.getContext("2d");
    if (!src || !ctx) return null;
    out.width = Math.round(W * EXPORT_SCALE);
    out.height = Math.round(H * EXPORT_SCALE);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, out.width, out.height);
    return out;
  };

  const downloadCanvas = () => {
    const out = exportCanvas("canvas");
    if (!out) return;
    const a = document.createElement("a");
    a.download = `couverture-${title || "livre"}.png`;
    a.href = out.toDataURL("image/png");
    a.click();
  };

  const downloadAiCanvas = () => {
    const out = exportCanvas("ai");
    if (!out) return;
    const a = document.createElement("a");
    a.download = `couverture-ia-${title || "livre"}.png`;
    a.href = out.toDataURL("image/png");
    a.click();
  };

  const assignCoverToBook = (fromCanvas: "canvas" | "ai") => {
    const out = exportCanvas(fromCanvas);
    if (!assignTarget || !out) return;
    const dataUrl = out.toDataURL("image/jpeg", 0.9); // JPEG : une PNG à cette taille alourdirait toute la bibliothèque
    const book = books.find(b => b.id === assignTarget);
    if (!book) return;
    // L'ancienne couverture n'est gardée nulle part : on ne l'écrase pas sans accord.
    if (book.coverDataUrl && !window.confirm(`« ${book.title} » a déjà une couverture. La remplacer ?`)) return;
    setAssignError("");
    try {
      saveBook({ ...book, hasCover: true, coverDataUrl: dataUrl, updatedAt: new Date().toISOString() });
    } catch (e) { setAssignError(e instanceof Error ? e.message : "Sauvegarde impossible."); return; }
    setAssigned(true);
    setTimeout(() => setAssigned(false), 2500);
  };

  const buildProxyUrl = (seed: number) => {
    const style = AI_MODELS.find(m => m.id === aiModel)?.style;
    const prompt = [aiPrompt || `Theme: "${title}"`, style].filter(Boolean).join(", ");
    return `/api/generate-cover?prompt=${encodeURIComponent(prompt)}&seed=${seed}`;
  };

  /** Fetch image via our proxy (avoids CORS), draw onto canvas */
  const fetchAndDraw = async (proxyUrl: string): Promise<string> => {
    const res = await fetch(proxyUrl);
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Erreur ${res.status}`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  };

  const drawBlobOnCanvas = (blobUrl: string) => {
    const img = new window.Image();
    img.onload = () => {
      if (aiCanvasRef.current) drawAiOverlay(aiCanvasRef.current, img, title, author);
      // Don't revoke yet — the useEffect needs the URL to redraw on title/author change
      setAiLoading(false);
      setAiReady(true);
      setAiUrl(blobUrl); // keep blob URL in state for redraw useEffect
    };
    img.onerror = () => {
      setAiError("Impossible d'afficher l'image. Change de modèle ou réessaie.");
      setAiLoading(false);
    };
    img.src = blobUrl;
  };

  const generateAI = async () => {
    if (!aiPrompt && !title) return;
    setAiLoading(true);
    setAiReady(false);
    setAiError("");
    setQrData("");
    // Images précédentes libérées (sinon chaque génération garde son image en mémoire).
    if (aiUrl) URL.revokeObjectURL(aiUrl);
    abVariants.forEach(v => URL.revokeObjectURL(v.blob));
    setAiUrl("");
    setAbVariants([]);
    try {
      // eslint-disable-next-line react-hooks/purity -- appelé dans un gestionnaire d'événement, pas pendant le rendu
      const blobUrl = await fetchAndDraw(buildProxyUrl(Math.floor(Math.random() * 99999)));
      drawBlobOnCanvas(blobUrl); // sets aiUrl + aiReady inside onload
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Génération échouée";
      setAiError(`Erreur : ${msg}`);
      setAiLoading(false);
    }
  };

  const generateVariants = async () => {
    if (!aiPrompt && !title) return;
    setAbLoading(true);
    abVariants.forEach(v => URL.revokeObjectURL(v.blob));
    setAbVariants([]);
    const seeds = [
      Math.floor(Math.random() * 99999),
      Math.floor(Math.random() * 99999),
      Math.floor(Math.random() * 99999),
    ];
    try {
      // Fetch all 3 in parallel
      const blobs = await Promise.all(
        seeds.map(async (seed) => {
          const res = await fetch(buildProxyUrl(seed));
          if (!res.ok) throw new Error(`${res.status}`);
          const blob = await res.blob();
          return { blob: URL.createObjectURL(blob), seed };
        })
      );
      setAbVariants(blobs);
    } catch {
      setAiError("Impossible de générer les variantes. Réessaie.");
    }
    setAbLoading(false);
  };

  const selectVariant = (blobUrl: string) => {
    setAiLoading(true);
    setAiReady(false);
    setAiError("");
    setQrData("");
    abVariants.forEach(v => { if (v.blob !== blobUrl) URL.revokeObjectURL(v.blob); });
    if (aiUrl && aiUrl !== blobUrl) URL.revokeObjectURL(aiUrl);
    setAbVariants([]);
    drawBlobOnCanvas(blobUrl);
  };

  const applyQrCode = async () => {
    if (!aiCanvasRef.current || !qrUrl) return;
    try {
      setQrData(await QRCode.toDataURL(qrUrl, { width: 80, margin: 1, color: { dark: "#ffffff", light: "#00000000" } }));
    } catch (e) { setAiError(`QR code impossible : ${e instanceof Error ? e.message : "erreur"}`); }
    setShowQr(false);
  };

  const ic = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none focus:border-purple-500/50";

  const handleAssignSelect = (bookId: string) => {
    setAssignTarget(bookId);
    const b = books.find(bk => bk.id === bookId);
    if (b) {
      setTitle(b.title);
      setAuthor(b.authorName || "");
    }
  };

  const renderAssignSection = (from: "canvas" | "ai") => books.length > 0 ? (
    <div className="pt-3 border-t border-white/5">
      <label className="text-white/60 text-sm mb-2 flex items-center gap-1"><BookOpen size={13} /> Assigner à un livre</label>
      <div className="flex gap-2">
        <select value={assignTarget} onChange={e => handleAssignSelect(e.target.value)} aria-label="Livre qui reçoit la couverture"
          className="flex-1 bg-[#111] border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm focus:outline-none">
          <option value="">Choisir un livre...</option>
          {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
        </select>
        <button onClick={() => assignCoverToBook(from)} disabled={!assignTarget || (from === "ai" && !aiReady)}
          className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-all disabled:opacity-40 ${assigned ? "bg-emerald-500 text-white" : "bg-purple-500 hover:bg-purple-600 text-white"}`}>
          {assigned ? <><Check size={14} /> Assignée</> : "Assigner"}
        </button>
      </div>
      {assigned && <p className="text-emerald-400 text-xs mt-1.5">✓ Couverture sauvegardée dans la bibliothèque</p>}
      {assignError && <p className="text-red-400 text-xs mt-1.5">{assignError}</p>}
    </div>
  ) : null;

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">Générateur de Couvertures</h1>
        <p className="text-white/50">Création instantanée par Canvas · Génération IA · Assignation au livre</p>
      </div>

      <div className="flex gap-2 mb-8 p-1 bg-white/[0.03] border border-white/[0.06] rounded-xl w-fit">
        {[{ id: "canvas", icon: Layout, label: "Couverture Instantanée" }, { id: "ai", icon: Wand2, label: "Génération IA" }].map(({ id, icon: Icon, label }) => (
          <button key={id} onClick={() => setTab(id as "canvas" | "ai")} aria-pressed={tab === id}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${tab === id ? "bg-purple-500 text-white" : "text-white/50 hover:text-white"}`}>
            <Icon size={15} />{label}
          </button>
        ))}
      </div>

      {/* ── CANVAS TAB ─────────────────────────────────────────────── */}
      {tab === "canvas" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8">
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6 space-y-4 md:space-y-5">

            {books.length > 0 && (
              <div>
                <label className="text-white/60 text-sm mb-2 flex items-center gap-1 block"><BookOpen size={13} /> Importer depuis un livre</label>
                <select value={assignTarget} onChange={e => handleAssignSelect(e.target.value)} aria-label="Importer depuis un livre"
                  className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none">
                  <option value="">Choisir un livre existant...</option>
                  {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
              </div>
            )}

            <div>
              <label className="text-white/60 text-sm mb-2 block">Titre du livre</label>
              <input value={title} onChange={e => setTitle(e.target.value)} aria-label="Titre du livre" placeholder="Mon Livre Incroyable" className={ic} />
            </div>
            <div>
              <label className="text-white/60 text-sm mb-2 block">Auteur</label>
              <input value={author} onChange={e => setAuthor(e.target.value)} aria-label="Auteur" placeholder="Ton nom" className={ic} />
            </div>
            <div>
              <label className="text-white/60 text-sm mb-2 block">Sous-titre (optionnel)</label>
              <input value={subtitle} onChange={e => setSubtitle(e.target.value)} aria-label="Sous-titre" placeholder="La méthode complète en 30 jours" className={ic} />
            </div>

            <div>
              <label className="text-white/60 text-sm mb-2 flex items-center gap-1"><Palette size={13} /> Thème</label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {templates.map(t => (
                  <button key={t.id} onClick={() => setTpl(t)} aria-pressed={tpl.id === t.id}
                    className={`rounded-xl p-1.5 border transition-all ${tpl.id === t.id ? "border-purple-500/70 scale-105" : "border-white/[0.06]"}`}>
                    <div className="h-10 rounded-lg mb-1"
                      style={{ background: `linear-gradient(160deg, ${t.c1}, ${t.c2})`, borderBottom: `3px solid ${t.accent}` }} />
                    <p className="text-white/50 text-xs text-center leading-none">{t.name}</p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-white/60 text-sm mb-2 block">Décoration</label>
              <div className="flex gap-2 flex-wrap">
                {DECOS.map(d => (
                  <button key={d} onClick={() => setDeco(d)} aria-pressed={deco === d}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all ${deco === d ? "bg-purple-500 text-white" : "bg-white/5 text-white/50 hover:text-white"}`}>
                    {d}
                  </button>
                ))}
              </div>
            </div>

            {renderAssignSection("canvas")}

            <button onClick={downloadCanvas}
              className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white rounded-xl font-medium transition-all">
              <Download size={16} /> Télécharger PNG (1707×2560, format KDP)
            </button>
          </div>

          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-6 flex flex-col items-center justify-center">
            <div className="flex items-center justify-between mb-5 w-full max-w-xs">
              <div className="flex items-center gap-2">
                <Sparkles size={14} className="text-emerald-400" />
                <span className="text-emerald-400 text-sm font-medium">Aperçu temps réel</span>
              </div>
              <button onClick={() => setShow3D(!show3D)} aria-pressed={show3D}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${show3D ? "bg-purple-500 text-white" : "bg-white/10 text-white/50 hover:text-white"}`}>
                {show3D ? "Vue 2D" : "Vue 3D"}
              </button>
            </div>
            <div style={show3D ? { perspective: "900px" } : {}}>
              <div style={show3D ? {
                transform: "rotateY(-28deg) rotateX(4deg)",
                transformStyle: "preserve-3d",
                filter: "drop-shadow(30px 30px 50px rgba(0,0,0,0.8))",
                transition: "transform 0.4s ease",
              } : { transition: "transform 0.4s ease" }}>
                <canvas ref={canvasRef} style={{ width: 224, height: 336, borderRadius: show3D ? "4px 12px 12px 4px" : "12px" }}
                  className="shadow-2xl shadow-purple-500/25 border border-white/10" />
                {show3D && (
                  <div style={{
                    position: "absolute", top: 0, left: -30, width: 30, height: 336,
                    background: `linear-gradient(to right, ${tpl.c2}, ${tpl.c1})`,
                    borderRadius: "4px 0 0 4px",
                    transform: "rotateY(-90deg) translateX(-15px)",
                    transformOrigin: "right center",
                    boxShadow: "-5px 0 15px rgba(0,0,0,0.5)",
                  }} />
                )}
              </div>
            </div>
            <p className="text-white/20 text-xs mt-4">Aperçu réduit · export et assignation en 1707 × 2560 px (KDP)</p>
          </div>
        </div>
      )}

      {/* ── AI TAB ─────────────────────────────────────────────────── */}
      {tab === "ai" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8">
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6 space-y-4 md:space-y-5">

            {books.length > 0 && (
              <div>
                <label className="text-white/60 text-sm mb-2 flex items-center gap-1 block"><BookOpen size={13} /> Importer depuis un livre existant</label>
                <select value={assignTarget} onChange={e => handleAssignSelect(e.target.value)} aria-label="Importer depuis un livre"
                  className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none">
                  <option value="">Choisir un livre...</option>
                  {books.map(b => <option key={b.id} value={b.id}>{b.title} — {b.category}</option>)}
                </select>
              </div>
            )}

            <div>
              <label className="text-white/60 text-sm mb-2 block">Titre du livre <span className="text-white/30">(affiché sur la couverture)</span></label>
              <input value={title} onChange={e => setTitle(e.target.value)} aria-label="Titre du livre" placeholder="Mon Livre" className={ic} />
            </div>
            <div>
              <label className="text-white/60 text-sm mb-2 block">Auteur <span className="text-white/30">(affiché sur la couverture)</span></label>
              <input value={author} onChange={e => setAuthor(e.target.value)} aria-label="Auteur" placeholder="Ton nom" className={ic} />
            </div>
            <div>
              <label className="text-white/60 text-sm mb-2 block">Description visuelle</label>
              <textarea value={aiPrompt} aria-label="Description visuelle" onChange={e => setAiPrompt(e.target.value)} rows={4}
                placeholder="Ex: Fond sombre premium, ville futuriste la nuit, tons violets et dorés, style luxe..."
                className={`${ic} resize-none`} />
            </div>

            <div>
              <label className="text-white/60 text-sm mb-2 block">Style de rendu <span className="text-white/30">(générateur FLUX)</span></label>
              <div className="grid grid-cols-2 gap-2">
                {AI_MODELS.map(m => (
                  <button key={m.id} onClick={() => setAiModel(m.id)} aria-pressed={aiModel === m.id}
                    className={`px-3 py-2 rounded-xl text-xs font-medium transition-all border ${aiModel === m.id ? "bg-purple-500/30 border-purple-500/50 text-purple-200" : "bg-white/[0.03] border-white/[0.06] text-white/40 hover:text-white"}`}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button onClick={generateAI} disabled={aiLoading || abLoading || (!aiPrompt && !title)}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 disabled:opacity-50 text-white rounded-xl font-medium transition-all">
                {aiLoading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Wand2 size={16} />}
                {aiLoading ? "Génération en cours..." : "Générer"}
              </button>
              <button onClick={generateVariants} disabled={aiLoading || abLoading || (!aiPrompt && !title)}
                className="flex items-center justify-center gap-2 px-4 py-3 bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-50 text-white/70 rounded-xl text-sm font-medium transition-all"
                title="Générer 3 variantes A/B/C" aria-label="Générer 3 variantes A/B/C">
                <Grid3x3 size={15} />
                <span className="text-xs">A/B/C</span>
              </button>
            </div>

            {aiError && (
              <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                <p className="text-red-400 text-xs">{aiError}</p>
              </div>
            )}

            {aiReady && (
              <>
                {renderAssignSection("ai")}
                <div className="flex gap-2">
                  <button onClick={downloadAiCanvas}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 text-emerald-300 rounded-xl text-sm font-medium transition-all">
                    <Download size={14} /> Télécharger
                  </button>
                  <button onClick={() => setShowQr(true)}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white/5 border border-white/10 hover:bg-white/10 text-white/60 rounded-xl text-sm transition-all"
                    title="Ajouter QR code" aria-label="Ajouter un QR code">
                    <QrCode size={14} />
                  </button>
                </div>
              </>
            )}

            {/* QR code panel */}
            {showQr && (
              <div className="p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl space-y-3">
                <p className="text-white/60 text-sm font-medium">QR Code sur la couverture</p>
                <input value={qrUrl} onChange={e => setQrUrl(e.target.value)} aria-label="Lien du QR code" type="url"
                  placeholder="https://ton-site.com/livre" className={ic} />
                <div className="flex gap-2">
                  <button onClick={applyQrCode} disabled={!qrUrl}
                    className="flex-1 py-2 bg-purple-500/20 border border-purple-500/30 hover:bg-purple-500/30 text-purple-300 rounded-xl text-sm transition-colors disabled:opacity-40">
                    Appliquer le QR code
                  </button>
                  <button onClick={() => setShowQr(false)} className="px-4 py-2 bg-white/5 text-white/40 rounded-xl text-sm">Annuler</button>
                </div>
              </div>
            )}
          </div>

          {/* AI Preview */}
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-6 flex flex-col items-center justify-center min-h-[500px]">

            {/* Loading spinner */}
            {aiLoading && (
              <div className="text-center">
                <div className="w-16 h-16 border-2 border-purple-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                <p className="text-white font-medium">Génération en cours...</p>
                <p className="text-white/40 text-sm mt-1">30 secondes à 2 minutes selon le modèle</p>
              </div>
            )}

            {/* A/B loading spinner */}
            {abLoading && (
              <div className="text-center">
                <div className="w-16 h-16 border-2 border-purple-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                <p className="text-white font-medium">Génération des 3 variantes...</p>
                <p className="text-white/40 text-sm mt-1">Téléchargement en parallèle, ~1-2 minutes</p>
              </div>
            )}

            {/* Empty state */}
            {!aiLoading && !abLoading && !aiReady && !abVariants.length && (
              <div className="text-center">
                <div className="w-32 h-44 rounded-lg border-2 border-dashed border-white/10 flex items-center justify-center mb-4 mx-auto">
                  <Wand2 size={32} className="text-white/20" />
                </div>
                <p className="text-white/30 text-sm">La couverture IA apparaîtra ici</p>
                <p className="text-white/20 text-xs mt-2">Le titre et l&apos;auteur seront ajoutés automatiquement</p>
              </div>
            )}

            {/* AI canvas — drawn server-side via proxy, no CORS issue */}
            <canvas ref={aiCanvasRef}
              style={{ width: 224, height: 336, borderRadius: "12px", display: aiReady && !abVariants.length ? "block" : "none" }}
              className="shadow-2xl shadow-purple-500/30 border border-white/10 mb-4" />

            {aiReady && !abVariants.length && !aiLoading && (
              <button onClick={generateAI}
                className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/60 rounded-xl text-sm mt-2">
                <RefreshCw size={13} /> Regénérer
              </button>
            )}

            {/* A/B/C Variants grid — using blob URLs (no CORS) */}
            {abVariants.length > 0 && !abLoading && (
              <div className="w-full">
                <p className="text-white/50 text-xs mb-3 text-center">Clique pour sélectionner une variante</p>
                <div className="grid grid-cols-3 gap-2 md:gap-3">
                  {abVariants.map(({ blob }, i) => (
                    <div key={i} className="relative group">
                      <button onClick={() => selectVariant(blob)} className="w-full">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={blob} alt={`Variante ${String.fromCharCode(65 + i)}`}
                          className="w-full rounded-xl border border-white/10 group-hover:border-purple-500/60 transition-all" />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all rounded-xl flex items-center justify-center">
                          <span className="text-white font-bold text-sm">Choisir {String.fromCharCode(65 + i)}</span>
                        </div>
                      </button>
                      <span className="absolute top-2 left-2 bg-purple-500 text-white text-xs font-bold px-2 py-0.5 rounded-lg">
                        {String.fromCharCode(65 + i)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


