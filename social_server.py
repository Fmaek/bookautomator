"""
BookAutomator — Serveur de publication automatique
Lance: python social_server.py
Puis ouvre l'app et configure les identifiants dans Studio Social > Comptes
"""
import asyncio, base64, re, io, json, os, subprocess, time, uuid, threading
from datetime import datetime
from pathlib import Path
from typing import Optional, List

from fastapi import FastAPI, BackgroundTasks, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, JSONResponse
from pydantic import BaseModel
import uvicorn

# ── Dépendances vidéo optionnelles ────────────────────────────────────────────
try:
    import imageio, imageio_ffmpeg
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
    HAS_VIDGEN = True
except ImportError:
    HAS_VIDGEN = False
    print("⚠  imageio/Pillow non installés — génération vidéo HD désactivée.")
    print("   Lance: pip install imageio imageio-ffmpeg Pillow numpy")

# ── Wan2.1 — local (GPU) ──────────────────────────────────────────────────────
try:
    import torch
    from diffusers import WanPipeline
    from diffusers.utils import export_to_video
    HAS_WAN_LOCAL = torch.cuda.is_available()
    if HAS_WAN_LOCAL:
        print("✓ GPU CUDA détecté — Wan2.1 local disponible")
    else:
        print("⚠  Wan2.1 local : aucun GPU CUDA — utilisation HuggingFace Spaces")
except ImportError:
    HAS_WAN_LOCAL = False

# ── Wan2.1 — HuggingFace Spaces (gratuit, sans GPU) ──────────────────────────
try:
    from gradio_client import Client as GradioClient
    HAS_GRADIO = True
except ImportError:
    HAS_GRADIO = False
    print("⚠  gradio_client non installé. Lance: pip install gradio_client")

# ── Token HuggingFace ────────────────────────────────────────────────────────
HF_TOKEN: str = os.environ.get("HF_TOKEN", "")

_wan_pipe = None  # pipeline local chargé à la demande

# ── Install check ─────────────────────────────────────────────────────────────
try:
    from instagrapi import Client as InstaClient
    HAS_INSTA = True
except ImportError:
    HAS_INSTA = False
    print("⚠  instagrapi non installé — Instagram désactivé. Lance: pip install instagrapi")

try:
    from playwright.async_api import async_playwright
    HAS_PLAYWRIGHT = True
except ImportError:
    HAS_PLAYWRIGHT = False
    print("⚠  playwright non installé — TikTok/Twitter via navigateur désactivé.")
    print("   Lance: pip install playwright && python -m playwright install chromium")

# ── Data ──────────────────────────────────────────────────────────────────────
QUEUE_FILE = Path("queue.json")
SESSIONS_DIR = Path("sessions")
SESSIONS_DIR.mkdir(exist_ok=True)
COVERS_DIR = Path("covers")
COVERS_DIR.mkdir(exist_ok=True)

# ── Identifiants : trousseau de l'OS (Windows Credential Manager) ─────────────
try:
    import keyring
    from keyring.errors import PasswordDeleteError
    HAS_KEYRING = True
except ImportError:
    keyring = None
    HAS_KEYRING = False
    print("⚠  keyring non installé — identifiants désactivés. Lance: python -m pip install keyring")

KEYRING_SERVICE = "bookautomator-social"
# Liste blanche : plateforme -> champs acceptés (tous obligatoires).
CRED_FIELDS = {"instagram": ("username", "password"), "pexels": ("api_key",)}
SESSION_PLATFORMS = ("tiktok", "twitter", "facebook")  # sessions navigateur (fichiers), pas de secret saisi
KEYRING_MISSING = "Trousseau système indisponible : installe keyring (python -m pip install keyring). Aucun identifiant n'est enregistré en clair."

class KeyringUnavailable(RuntimeError):
    pass

def is_valid_platform(platform: str) -> bool:
    return platform in CRED_FIELDS

def clean_credential(platform: str, data: dict) -> dict:
    """Garde seulement les champs autorisés, non vides. ValueError si incomplet."""
    if not is_valid_platform(platform):
        raise ValueError("plateforme inconnue")
    if not isinstance(data, dict):
        raise ValueError("format invalide")
    out = {}
    for f in CRED_FIELDS[platform]:
        v = data.get(f)
        if not isinstance(v, str) or not v.strip():
            raise ValueError(f"champ manquant : {f}")
        # Clé API : ASCII imprimable uniquement (pas d'espaces cachés ni d'emojis).
        out[f] = re.sub(r"[^\x20-\x7E]", "", v).strip() if f == "api_key" else v.strip()
    return out

def get_credential(platform: str) -> dict:
    if not HAS_KEYRING or not is_valid_platform(platform):
        return {}
    try:
        raw = keyring.get_password(KEYRING_SERVICE, platform)
        return json.loads(raw) if raw else {}
    except Exception as e:
        print(f"keyring lecture {platform}: {type(e).__name__}")
        return {}

def set_credential(platform: str, data: dict) -> dict:
    clean = clean_credential(platform, data)
    if not HAS_KEYRING:
        raise KeyringUnavailable(KEYRING_MISSING)
    keyring.set_password(KEYRING_SERVICE, platform, json.dumps(clean))
    return clean

def delete_credential(platform: str) -> None:
    if not HAS_KEYRING:
        raise KeyringUnavailable(KEYRING_MISSING)
    try:
        keyring.delete_password(KEYRING_SERVICE, platform)
    except PasswordDeleteError:
        pass  # déjà absent

def adopt_legacy_credentials(creds) -> None:
    """Migration unique : un ancien client envoie encore ses identifiants → trousseau si vide."""
    if not isinstance(creds, dict) or not HAS_KEYRING:
        return
    legacy = {"instagram": creds.get("instagram"), "pexels": {"api_key": creds.get("pexelsKey") or creds.get("pexels_key")}}
    for platform, data in legacy.items():
        if get_credential(platform):
            continue
        try:
            set_credential(platform, data or {})
        except (ValueError, KeyringUnavailable):
            pass
        except Exception as e:
            print(f"keyring migration {platform}: {type(e).__name__}")

def strip_queue_credentials(q: list) -> tuple[list, list]:
    """Retire `credentials` des entrées de file. Renvoie (file propre, identifiants trouvés)."""
    found = [i["credentials"] for i in q if isinstance(i, dict) and i.get("credentials")]
    clean = [{k: v for k, v in i.items() if k != "credentials"} if isinstance(i, dict) else i for i in q]
    return clean, found

def load_queue():
    if not QUEUE_FILE.exists():
        return []
    q = json.loads(QUEUE_FILE.read_text(encoding="utf-8"))
    clean, legacy = strip_queue_credentials(q)
    if clean != q:
        for creds in legacy:
            adopt_legacy_credentials(creds)
        save_queue(clean)  # réécrit la file sans aucun secret
    return clean

def save_queue(q):
    QUEUE_FILE.write_text(json.dumps(q, ensure_ascii=False, indent=2), encoding="utf-8")

# ── Constantes vidéo ──────────────────────────────────────────────────────────
THEME_COLORS = {
    "dark":   {"bg1":(13,13,26),   "bg2":(26,10,46),  "acc":(168,85,247)},
    "gold":   {"bg1":(26,18,0),    "bg2":(45,30,0),   "acc":(245,158,11)},
    "ocean":  {"bg1":(0,17,26),    "bg2":(0,26,46),   "acc":(6,182,212)},
    "fire":   {"bg1":(26,5,0),     "bg2":(45,10,0),   "acc":(239,68,68)},
    "forest": {"bg1":(0,26,10),    "bg2":(0,45,18),   "acc":(16,185,129)},
    "rose":   {"bg1":(26,0,16),    "bg2":(45,0,32),   "acc":(236,72,153)},
}
FORMAT_SIZES = {"portrait":(540,960), "square":(540,540), "landscape":(960,540)}
PEXELS_QUERIES = {
    "développement":"motivation success achievement",
    "self-help":"motivation success achievement",
    "romance":"romantic couple sunset love",
    "thriller":"dark city mystery suspense night",
    "horreur":"dark scary mysterious",
    "fiction":"cinematic dramatic sky",
    "fantasy":"fantasy magical forest mystical",
    "sci-fi":"futuristic technology space",
    "science-fiction":"futuristic technology space",
    "business":"professional business office success",
    "finance":"money wealth success finance",
    "spiritualité":"meditation peaceful nature zen",
    "histoire":"ancient architecture vintage history",
    "cuisine":"food cooking kitchen",
    "santé":"health wellness nature",
    "policier":"detective mystery dark street night",
}

# ── Wan2.1 : prompts et génération ───────────────────────────────────────────
_WAN_CAT: dict[str,str] = {
    "développement": "inspiring journey of personal growth, achievement visualization, motivational path",
    "self-help":     "inspiring journey of personal growth, achievement visualization, motivational path",
    "romance":       "romantic atmosphere, warm soft lighting, petals floating, emotional",
    "thriller":      "tense dark mysterious atmosphere, dramatic shadows, suspenseful noir",
    "horreur":       "haunting dark atmosphere, eerie fog, dramatic shadows, horror",
    "fantasy":       "magical mystical landscape, ethereal glowing light, enchanted forest",
    "sci-fi":        "futuristic neon technology, space nebula, high-tech environment",
    "science-fiction":"futuristic neon technology, space nebula, high-tech environment",
    "business":      "professional modern architecture, dynamic city skyline, corporate success",
    "finance":       "gold coins, abstract financial growth charts, luxury aesthetic",
    "spiritualité":  "peaceful zen garden, soft golden sunrise, tranquil meditation",
    "histoire":      "ancient architecture, historical ruins, vintage cinematic aesthetic",
    "policier":      "dark rainy city night, detective noir, dramatic street lighting",
    "cuisine":       "beautiful food presentation, warm kitchen light, artistic close-up",
    "santé":         "fresh green nature, wellness outdoor, peaceful healthy lifestyle",
    "jeunesse":      "colorful vibrant world, playful magical, bright cheerful atmosphere",
}
_WAN_THEME: dict[str,str] = {
    "dark":   "deep purple dark tones, volumetric fog, cinematic shadows",
    "gold":   "warm golden hour light, amber tones, luxurious glow",
    "ocean":  "blue oceanic tones, fluid water movement, ethereal mist",
    "fire":   "warm orange red tones, dynamic flame energy, intense heat",
    "forest": "lush green tones, dappled light through leaves, organic life",
    "rose":   "soft pink rose tones, petals, romantic elegant atmosphere",
}
_WAN_TYPE: dict[str,str] = {
    "teaser":      "quick dramatic reveal, building tension, slow motion opening",
    "citation":    "peaceful contemplative slow pan, elegant minimal movement",
    "promo":       "dynamic inspiring commercial quality, smooth camera movement",
    "booktrailer": "epic sweeping cinematic movement, grand scale reveal",
    "shorts":      "energetic modern dynamic, trending visual style, eye-catching",
}
_WAN_NEG = ("text, watermark, logo, subtitle, people, faces, hands, fingers, "
            "blurry, low quality, ugly, distorted, overexposed, noisy, static, pixelated")

def build_wan_prompt(category: str, video_type: str, theme: str) -> tuple[str, str]:
    cat = category.lower().strip()
    cat_desc  = next((v for k,v in _WAN_CAT.items()  if k in cat), "dramatic cinematic atmosphere")
    thm_desc  = _WAN_THEME.get(theme,  "cinematic dramatic lighting")
    type_desc = _WAN_TYPE.get(video_type, "cinematic slow motion")
    prompt = (f"{cat_desc}, {thm_desc}, {type_desc}, "
              f"professional film quality 4K, smooth slow motion, abstract, no text, no watermark")
    return prompt, _WAN_NEG

async def generate_wan_video_bytes(category: str, video_type: str, theme: str,
                                   fmt: str = "portrait",
                                   hf_token: Optional[str] = None) -> Optional[bytes]:
    hf_token = hf_token or HF_TOKEN or None  # env var toujours disponible
    """Génère une vidéo background Wan2.1 (local GPU → HF Spaces → HF Inference API)."""
    global _wan_pipe
    prompt, negative = build_wan_prompt(category, video_type, theme)
    W, H = (480, 832) if fmt == "portrait" else (832, 480) if fmt == "landscape" else (624, 624)

    # ── Tentative 1 : GPU local ──────────────────────────────────────────────
    if HAS_WAN_LOCAL:
        try:
            if _wan_pipe is None:
                print("📦 Chargement Wan2.1-T2V-1.3B (première fois, ~3 min)…")
                _wan_pipe = WanPipeline.from_pretrained(
                    "Wan-AI/Wan2.1-T2V-1.3B", torch_dtype=torch.bfloat16
                )
                _wan_pipe.enable_model_cpu_offload()
                print("✓ Wan2.1 local chargé.")
            print(f"🎬 Wan2.1 local génère : {prompt[:80]}…")
            out = _wan_pipe(
                prompt=prompt, negative_prompt=negative,
                height=H, width=W,
                num_frames=49, guidance_scale=5.0, num_inference_steps=25,
            ).frames[0]
            tmp = COVERS_DIR / f"wan_{uuid.uuid4().hex}.mp4"
            export_to_video(out, str(tmp), fps=16)
            data = tmp.read_bytes(); tmp.unlink(missing_ok=True)
            print("✓ Wan2.1 local : vidéo générée.")
            return data
        except Exception as e:
            print(f"⚠ Wan2.1 local : {e}")

    # ── Tentative 2 : HuggingFace Spaces (avec token pour meilleur accès) ───
    if HAS_GRADIO:
        # Spaces publics Wan2.1 — avec ou sans auth
        spaces = [
            "Wan-AI/Wan2.1-T2V-1.3B",
            "multimodalart/wan",
            "fffiloni/wan-t2v",
            "Wan-Video/Wan2.1-T2V-1.3B",
        ]
        gradio_kwargs = {}
        if hf_token:
            gradio_kwargs["hf_token"] = hf_token  # accès authentifié + meilleurs quotas
        for space in spaces:
            try:
                print(f"🌐 Wan2.1 via HF Spaces ({space})…")
                client = GradioClient(space, verbose=False, **gradio_kwargs)
                # Essayer différentes signatures d'API
                api_calls = [
                    # (api_name, args)
                    ("/generate_video", (prompt, negative, 5.0, 25, 49)),
                    ("/predict",        (prompt, negative, 5.0, 25, 49)),
                    ("/infer",          (prompt, negative, 49, 5.0, 25)),
                    ("/run",            (prompt,)),
                    ("/generate",       (prompt, negative)),
                ]
                for api_name, args in api_calls:
                    try:
                        result = client.predict(*args, api_name=api_name)
                        vid_path = None
                        if isinstance(result, str):
                            vid_path = result
                        elif isinstance(result, dict):
                            vid_path = result.get("video") or result.get("value") or result.get("path")
                        elif isinstance(result, (list, tuple)) and result:
                            vid_path = result[0] if isinstance(result[0], str) else None
                        if vid_path and os.path.exists(str(vid_path)):
                            data = Path(vid_path).read_bytes()
                            print(f"✓ Wan2.1 HF Spaces OK ({space} / {api_name})")
                            return data
                    except Exception:
                        continue
            except Exception as e:
                print(f"⚠ Wan2.1 HF Spaces {space}: {e}")
                continue

    # ── Tentative 3 : HF Inference API (text-to-video, si disponible) ───────
    if hf_token:
        import requests as _req
        models_to_try = [
            "Wan-AI/Wan2.1-T2V-1.3B",
        ]
        for model in models_to_try:
            try:
                print(f"🌐 Wan2.1 via HF Inference API ({model})…")
                r = _req.post(
                    f"https://api-inference.huggingface.co/models/{model}",
                    headers={"Authorization": f"Bearer {hf_token}"},
                    json={"inputs": prompt, "parameters": {"negative_prompt": negative}},
                    timeout=120,
                )
                if r.status_code == 200 and r.headers.get("content-type", "").startswith("video"):
                    print(f"✓ Wan2.1 HF Inference API OK ({model})")
                    return r.content
            except Exception as e:
                print(f"⚠ Wan2.1 HF Inference API : {e}")

    print("⚠ Wan2.1 indisponible — utilisation du fond Pexels ou gradient")
    return None

# ── Helpers de rendu vidéo ────────────────────────────────────────────────────
if HAS_VIDGEN:
    def _get_font(size: int, bold: bool = False):
        candidates = [
            "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/Arial Bold.ttf" if bold else "C:/Windows/Fonts/Arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
        for p in candidates:
            try: return ImageFont.truetype(p, size)
            except: pass
        return ImageFont.load_default()

    def _wrap(draw, text: str, font, max_w: int) -> list:
        words = text.split()
        lines, cur = [], ""
        for w in words:
            test = (cur + " " + w).strip()
            if draw.textlength(test, font=font) > max_w and cur:
                lines.append(cur); cur = w
            else:
                cur = test
        if cur: lines.append(cur)
        return lines or [" "]

    def _gradient_bg(W: int, H: int, c1: tuple, c2: tuple) -> np.ndarray:
        arr = np.zeros((H, W, 3), dtype=np.uint8)
        for y in range(H):
            t = y / H
            arr[y, :] = [int(c1[i]*(1-t)+c2[i]*t) for i in range(3)]
        return arr

    def _vignette(frame: np.ndarray) -> np.ndarray:
        H, W = frame.shape[:2]
        Y, X = np.ogrid[:H, :W]
        dist = np.sqrt(((X-W/2)/(W*0.5))**2 + ((Y-H*0.45)/(H*0.45))**2)
        mask = np.clip(1 - dist*0.72, 0, 1)[..., np.newaxis]
        return np.clip(frame * mask, 0, 255).astype(np.uint8)

    def _grain(frame: np.ndarray, strength: int = 7) -> np.ndarray:
        noise = np.random.randint(-strength, strength+1, frame.shape, dtype=np.int16)
        return np.clip(frame.astype(np.int16)+noise, 0, 255).astype(np.uint8)

    def _load_cover(b64: str, max_w: int, max_h: int) -> Optional[Image.Image]:
        try:
            data = base64.b64decode(b64.split(",")[-1])
            img = Image.open(io.BytesIO(data)).convert("RGBA")
            img.thumbnail((max_w, max_h), Image.LANCZOS)
            return img
        except: return None

    def _render_frame(slide: dict, W: int, H: int, thm: dict,
                      bg_frames: list, gf: int, cover: Optional[Image.Image],
                      p: float, fade: float) -> np.ndarray:
        acc = thm["acc"]
        style = slide.get("style","normal")
        big = style in ["big","title","intro","climax"]

        # Fond
        if bg_frames:
            bg = bg_frames[gf % len(bg_frames)]
            base_arr = np.array(bg.convert("RGB").resize((W,H), Image.LANCZOS))
            overlay = _gradient_bg(W, H, thm["bg1"], thm["bg2"])
            frame_arr = np.clip(base_arr*0.42 + overlay*0.58, 0, 255).astype(np.uint8)
        else:
            frame_arr = _gradient_bg(W, H, thm["bg1"], thm["bg2"])

        img = Image.fromarray(frame_arr).convert("RGBA")

        # Lueur centrale
        glow = Image.new("RGBA",(W,H),(0,0,0,0))
        gd = ImageDraw.Draw(glow)
        for rm, al in [(0.65,12),(0.4,22),(0.2,35)]:
            r = int(W*rm); cx,cy = W//2,int(H*0.4)
            gd.ellipse([cx-r,cy-r,cx+r,cy+r], fill=(*acc,int(al*fade)))
        glow = glow.filter(ImageFilter.GaussianBlur(40))
        img = Image.alpha_composite(img, glow)
        draw = ImageDraw.Draw(img)

        text_cy = H*0.5

        # Couverture + Ken Burns
        if cover:
            zoom = 1 + 0.065*p
            cov_w = int(W*(0.52 if big else 0.27))
            cov_h = int(cov_w * cover.height/max(1,cover.width))
            zw,zh = int(cov_w*zoom), int(cov_h*zoom)
            scaled = cover.resize((zw,zh), Image.LANCZOS)
            cx_off,cy_off = (zw-cov_w)//2,(zh-cov_h)//2
            scaled = scaled.crop((cx_off,cy_off,cx_off+cov_w,cy_off+cov_h))
            cx = (W-cov_w)//2 if big else int(W*0.70)
            cy = int(H*0.09) if big else int(H*0.15)

            # Ombre portée derrière la couv
            shadow = Image.new("RGBA",(W,H),(0,0,0,0))
            sd = ImageDraw.Draw(shadow)
            pad=18
            sd.rounded_rectangle([cx-pad,cy-pad,cx+cov_w+pad,cy+cov_h+pad],
                                  radius=12, fill=(*acc,int(55*fade)))
            shadow = shadow.filter(ImageFilter.GaussianBlur(22))
            img = Image.alpha_composite(img, shadow)

            cov_rgba = scaled.convert("RGBA")
            alpha_ch = cov_rgba.getchannel("A")
            alpha_ch = alpha_ch.point(lambda x: int(x*fade))
            cov_rgba.putalpha(alpha_ch)
            img.paste(cov_rgba,(cx,cy),cov_rgba)
            draw = ImageDraw.Draw(img)
            if big: text_cy = H*0.77

        # Ligne accent
        line_y = int(H*0.70 if (cover and big) else H*0.085)
        lw = int(W*0.65*min(1, p*2.5))
        lx = (W-lw)//2
        draw.rectangle([lx,line_y,lx+lw,line_y+2], fill=(*acc,int(205*fade)))

        fade_a = int(255*fade)

        if style == "cta":
            bh = int(H*0.068); bw = int(W*0.76)
            bx = (W-bw)//2; by = int(text_cy - bh//2)
            btn_ov = Image.new("RGBA",(W,H),(0,0,0,0))
            bd = ImageDraw.Draw(btn_ov)
            bd.rounded_rectangle([bx,by,bx+bw,by+bh], radius=bh//2, fill=(*acc,fade_a))
            img = Image.alpha_composite(img, btn_ov)
            draw = ImageDraw.Draw(img)
            fnt = _get_font(int(W*0.038), bold=True)
            txt = slide["text"][:55]
            tw = draw.textlength(txt, font=fnt)
            draw.text(((W-tw)//2, by+(bh-int(W*0.038))//2), txt,
                      fill=(255,255,255,fade_a), font=fnt)
        else:
            fs = int(W*(0.074 if big else 0.052))
            fnt_m = _get_font(fs, bold=True)
            fnt_s = _get_font(int(W*0.030))

            # Reveal mots progressif
            words = slide["text"].split()
            shown = max(1, int(len(words)*min(1, p*2.8)))
            vis = " ".join(words[:shown])

            lines = _wrap(draw, vis or " ", fnt_m, int(W*0.84))
            lh = int(fs*1.38)
            tot_h = len(lines)*lh
            sy = int(text_cy - tot_h/2)
            slide_up = int((1-min(1,p*4))*H*0.022)

            for li, line in enumerate(lines):
                ty = sy + li*lh - slide_up
                if big:
                    # Glow multi-pass
                    for ox,oy in [(-2,-2),(2,-2),(-2,2),(2,2),(0,-3),(3,0),(-3,0),(0,3)]:
                        draw.text((W//2+ox, ty+oy), line, fill=(*acc,int(55*fade)),
                                  font=fnt_m, anchor="mt")
                    draw.text((W//2, ty), line, fill=(*acc,fade_a), font=fnt_m, anchor="mt")
                else:
                    # Ombre portée
                    draw.text((W//2+2, ty+2), line, fill=(0,0,0,int(160*fade)),
                              font=fnt_m, anchor="mt")
                    draw.text((W//2, ty), line, fill=(255,255,255,fade_a),
                              font=fnt_m, anchor="mt")

            if slide.get("subtext") and p > 0.35:
                sub_fade = min(1,(p-0.35)/0.3)
                sub_y = sy+tot_h+int(W*0.04)
                for si, sl2 in enumerate(_wrap(draw, slide["subtext"], fnt_s, int(W*0.78))):
                    draw.text((W//2, sub_y+si*int(W*0.037)), sl2,
                              fill=(200,200,200,int(fade_a*sub_fade)), font=fnt_s, anchor="mt")

        result = np.array(img.convert("RGB"))
        result = _vignette(result)
        result = _grain(result, 6)
        # Letterbox
        bh = int(H*0.075)
        result[:bh] = 0; result[-bh:] = 0
        # Fondu
        if fade < 0.98:
            result = np.clip(result*fade, 0, 255).astype(np.uint8)
        return result

# ── FastAPI ───────────────────────────────────────────────────────────────────
app = FastAPI(title="BookAutomator Social Server")
# Serveur local uniquement : seule l'app Next (localhost) peut l'appeler depuis un navigateur.
ALLOWED_ORIGINS = {"http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000",
                   "http://127.0.0.1:3001", "http://localhost:8001", "http://127.0.0.1:8001"}
ALLOWED_HOSTS = {"localhost", "127.0.0.1"}

@app.middleware("http")
async def local_only(request: Request, call_next):
    # Bloque CSRF (Origin étrangère) et DNS rebinding (Host étranger).
    origin = request.headers.get("origin")
    host = (request.headers.get("host") or "").rsplit(":", 1)[0]
    if (origin and origin not in ALLOWED_ORIGINS) or host not in ALLOWED_HOSTS:
        return JSONResponse({"ok": False, "error": "origine refusée"}, status_code=403)
    return await call_next(request)

app.add_middleware(CORSMiddleware, allow_origins=sorted(ALLOWED_ORIGINS), allow_methods=["*"], allow_headers=["*"])

def _public(item: dict) -> dict:
    """Ne renvoie jamais les identifiants stockés."""
    return {k: v for k, v in item.items() if k != "credentials"}

class PostRequest(BaseModel):
    text: str
    platforms: list[str]
    image_base64: Optional[str] = None
    credentials: dict = {}

class QueueItem(BaseModel):
    title: str
    text: str
    platforms: list[str]
    image_base64: Optional[str] = None
    credentials: dict = {}
    scheduled_at: Optional[str] = None

class VideoGenRequest(BaseModel):
    slides: List[dict]
    theme: str = "dark"
    format: str = "portrait"
    book_title: str = ""
    book_category: str = ""
    cover_base64: Optional[str] = None
    pexels_key: Optional[str] = None
    music_base64: Optional[str] = None  # audio FLAC en base64 (généré côté Next.js)
    use_wan: bool = False               # utiliser Wan2.1 pour le fond

class WanStatusResponse(BaseModel):
    has_local_gpu: bool
    has_gradio_client: bool
    model_loaded: bool

# ── Instagram (instagrapi — username + password, sans API) ────────────────────
_insta_client: Optional["InstaClient"] = None  # type: ignore

def get_insta_client(username: str, password: str):
    global _insta_client
    if not re.fullmatch(r"[A-Za-z0-9._]{1,30}", username or ""):
        raise ValueError("nom d'utilisateur Instagram invalide")
    session_file = SESSIONS_DIR / f"ig_{username}.json"
    cl = InstaClient() if HAS_INSTA else None
    if cl is None:
        raise RuntimeError("instagrapi non installé")
    if session_file.exists():
        cl.load_settings(str(session_file))
        cl.login(username, password)
    else:
        cl.login(username, password)
        cl.dump_settings(str(session_file))
    _insta_client = cl
    return cl

def post_instagram(text: str, username: str, password: str, image_base64: Optional[str] = None) -> dict:
    try:
        cl = get_insta_client(username, password)
        if image_base64:
            # Save image temp file
            img_path = COVERS_DIR / f"cover_{uuid.uuid4().hex}.jpg"
            img_data = base64.b64decode(image_base64.split(",")[-1])
            img_path.write_bytes(img_data)
            media = cl.photo_upload(str(img_path), caption=text)
            img_path.unlink(missing_ok=True)
            return {"ok": True, "id": str(media.pk)}
        else:
            # Post to story or use a blank white image
            img_path = COVERS_DIR / "blank.jpg"
            if not img_path.exists():
                # Create a minimal white JPEG
                import struct, zlib
                blank_b64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAABgUEB"
                img_path.write_bytes(base64.b64decode(blank_b64 + "A" * (len(blank_b64) % 4)))
            media = cl.photo_upload(str(img_path), caption=text)
            return {"ok": True, "id": str(media.pk)}
    except Exception as e:
        return {"ok": False, "error": str(e)}

# ── Playwright helpers ────────────────────────────────────────────────────────
async def _find_first(page, selectors: list[str], timeout: int = 3000):
    """Retourne le premier élément trouvé parmi une liste de sélecteurs."""
    for sel in selectors:
        try:
            el = await page.wait_for_selector(sel, timeout=timeout)
            if el:
                return el
        except Exception:
            pass
    return None

# ── Sessions navigateur : un profil Chrome persistant par plateforme (méthode de TikTok AutoPoster) ──
# Le serveur tourne sans console : jamais d'input(), la connexion est détectée en surveillant la page.
LOGIN_URL_HINTS = ("login", "checkpoint", "i/flow", "signup")
LOGIN_WAIT_S = 270  # sous le délai de 5 min du navigateur côté app
_PROFILE_LOCKS: dict = {}

def _profile_lock(platform: str) -> asyncio.Lock:
    """Un seul Chromium à la fois par profil (sinon erreur de verrou du dossier)."""
    return _PROFILE_LOCKS.setdefault(platform, asyncio.Lock())

async def _open_profile(p, platform: str, headless: bool):
    """Contexte persistant (cookies + stockage gardés), vrai Chrome si présent, sans drapeau d'automatisation."""
    profile = SESSIONS_DIR / f"{platform}_profile"
    fresh = not profile.exists()
    # Visible : fenêtre maximisée et page à sa taille (un viewport fixe 1280×800 débordait d'un écran 1280×800
    # et cachait le champ du code de vérification). Pas de --no-sandbox : bandeau d'avertissement inutile.
    size = {"no_viewport": True} if not headless else {"viewport": {"width": 1280, "height": 800}}
    opts = dict(user_data_dir=str(profile), headless=headless, **size,
                args=["--disable-blink-features=AutomationControlled", "--start-maximized"],
                ignore_default_args=["--enable-automation"])
    try:
        ctx = await p.chromium.launch_persistent_context(channel="chrome", **opts)
    except Exception:
        ctx = await p.chromium.launch_persistent_context(**opts)
    old = SESSIONS_DIR / f"{platform}_session.json"
    if fresh and old.exists():  # reprend les cookies d'une ancienne session pour ne pas forcer une reconnexion
        try:
            await ctx.add_cookies(json.loads(old.read_text(encoding="utf-8")).get("cookies", []))
        except Exception as e:
            print(f"{platform}: anciens cookies non repris ({type(e).__name__})")
    return ctx

async def _is_logged_in(page) -> bool:
    if any(h in page.url.lower() for h in LOGIN_URL_HINTS):
        return False
    try:
        return not await page.locator('input[type="password"]').first.is_visible()
    except Exception:
        return True

async def _wait_logged_in(page, seconds: int = LOGIN_WAIT_S) -> bool:
    for _ in range(seconds // 2):
        await asyncio.sleep(2)
        try:
            if await _is_logged_in(page):
                await asyncio.sleep(3)  # laisser le site poser ses cookies
                return True
        except Exception:
            return False  # fenêtre fermée par l'utilisateur
    return False

async def _ensure_logged_in(page, context, session_file: str, platform: str, headless: bool = False) -> bool:
    """True si connecté. Fenêtre visible : attend que l'utilisateur se connecte (4 min 30). Invisible : False."""
    if await _is_logged_in(page):
        return True
    if headless:
        return False
    print(f"⚠  {platform}: connecte-toi dans la fenêtre ouverte (détection automatique).")
    if await _wait_logged_in(page):
        await context.storage_state(path=session_file)
        return True
    return False

def _session_expired(platform: str) -> dict:
    return {"ok": False, "error": f"{platform} : pas connecté — onglet Comptes → « Se connecter »"}

async def _human_type(el, text: str, delay: int = 35):
    """Frappe le texte caractère par caractère (anti-bot)."""
    await el.click()
    await el.type(text, delay=delay)

# ── Twitter/X ─────────────────────────────────────────────────────────────────
async def post_twitter_playwright(text: str) -> dict:
    if not HAS_PLAYWRIGHT:
        return {"ok": False, "error": "playwright non installé"}
    session_file = str(SESSIONS_DIR / "twitter_session.json")
    has_session = os.path.exists(session_file)

    async with _profile_lock("twitter"), async_playwright() as p:
        context = browser = await _open_profile(p, "twitter", headless=has_session)
        page = context.pages[0] if context.pages else await context.new_page()

        try:
            # Aller sur X/Twitter
            await page.goto("https://x.com/home", wait_until="domcontentloaded")
            await asyncio.sleep(3)

            if not await _ensure_logged_in(page, context, session_file, "Twitter/X", headless=has_session):
                await browser.close()
                return _session_expired("X")
            await page.goto("https://x.com/home", wait_until="domcontentloaded")
            await asyncio.sleep(3)

            # Cliquer sur le bouton "Poster" (compose)
            compose_btn = await _find_first(page, [
                'a[href="/compose/post"]',
                '[data-testid="SideNav_NewTweet_Button"]',
                '[aria-label="Post"]',
                '[aria-label="Publier"]',
            ])
            if compose_btn:
                await compose_btn.click()
                await asyncio.sleep(2)
            else:
                # Aller directement sur l'URL de composition
                await page.goto("https://x.com/compose/post", wait_until="domcontentloaded")
                await asyncio.sleep(3)

            # Zone de texte
            tweet_box = await _find_first(page, [
                '[data-testid="tweetTextarea_0"]',
                '[data-testid="tweetTextarea_0RichTextInputContainer"]',
                '.public-DraftEditor-content',
                '[contenteditable="true"][role="textbox"]',
            ], timeout=8000)
            if not tweet_box:
                await browser.close()
                return {"ok": False, "error": "Zone de texte introuvable — reconnecte-toi"}

            await _human_type(tweet_box, text[:280])
            await asyncio.sleep(1.5)

            # Bouton envoyer (avec retry)
            for attempt in range(3):
                send_btn = await _find_first(page, [
                    '[data-testid="tweetButtonInline"]',
                    '[data-testid="tweetButton"]',
                    'button[type="button"]:has-text("Post")',
                    'button[type="button"]:has-text("Publier")',
                ], timeout=5000)
                if send_btn:
                    await send_btn.click()
                    await asyncio.sleep(4)
                    await context.storage_state(path=session_file)
                    await browser.close()
                    return {"ok": True}
                await asyncio.sleep(2)

            await browser.close()
            return {"ok": False, "error": "Bouton Envoyer introuvable après 3 tentatives"}

        except Exception as e:
            try: await browser.close()
            except: pass
            return {"ok": False, "error": f"Erreur Twitter: {str(e)}"}

# ── Facebook ──────────────────────────────────────────────────────────────────
async def post_facebook_playwright(text: str, image_base64: Optional[str] = None) -> dict:
    if not HAS_PLAYWRIGHT:
        return {"ok": False, "error": "playwright non installé"}
    session_file = str(SESSIONS_DIR / "facebook_session.json")
    has_session = os.path.exists(session_file)

    async with _profile_lock("facebook"), async_playwright() as p:
        context = browser = await _open_profile(p, "facebook", headless=has_session)
        page = context.pages[0] if context.pages else await context.new_page()

        try:
            await page.goto("https://www.facebook.com", wait_until="domcontentloaded")
            await asyncio.sleep(4)

            if not await _ensure_logged_in(page, context, session_file, "Facebook", headless=has_session):
                await browser.close()
                return _session_expired("Facebook")
            await page.goto("https://www.facebook.com", wait_until="domcontentloaded")
            await asyncio.sleep(4)

            # Cliquer sur la boîte "Créer une publication"
            create_box = await _find_first(page, [
                '[aria-label="Créer une publication"]',
                '[aria-label="Create a post"]',
                '[aria-label="Quoi de neuf"]',
                '[data-testid="status-attachment-mentions-input"]',
                'div[role="button"][tabindex="0"]:has-text("pensez")',
                'div[role="button"][tabindex="0"]:has-text("quoi")',
                'div[role="button"][tabindex="0"]:has-text("neuf")',
            ], timeout=10000)

            if create_box:
                await create_box.click()
                await asyncio.sleep(2)

            # Zone de saisie du post
            text_area = await _find_first(page, [
                '[aria-label="À quoi pensez-vous ?"]',
                '[aria-label="What\'s on your mind"]',
                'div[contenteditable="true"][role="textbox"]',
                'div[contenteditable="true"][data-lexical-editor="true"]',
                '.notranslate[contenteditable="true"]',
            ], timeout=10000)

            if not text_area:
                await browser.close()
                return {"ok": False, "error": "Zone de saisie Facebook introuvable"}

            await text_area.click()
            await asyncio.sleep(0.5)
            # Utiliser keyboard pour Facebook (plus fiable que type())
            await page.keyboard.type(text, delay=25)
            await asyncio.sleep(2)

            # Uploader image si fournie
            if image_base64:
                try:
                    img_path = COVERS_DIR / f"fb_{uuid.uuid4().hex}.jpg"
                    img_data = base64.b64decode(image_base64.split(",")[-1])
                    img_path.write_bytes(img_data)
                    photo_btn = await _find_first(page, [
                        '[aria-label="Photo/vidéo"]',
                        '[aria-label="Photo/Video"]',
                        'input[type="file"][accept*="image"]',
                    ], timeout=3000)
                    if photo_btn:
                        await photo_btn.set_input_files(str(img_path))
                        await asyncio.sleep(4)
                    img_path.unlink(missing_ok=True)
                except Exception:
                    pass  # Image optionnelle, on continue sans

            # Bouton Publier avec retry
            for attempt in range(4):
                post_btn = await _find_first(page, [
                    '[aria-label="Publier"]',
                    '[aria-label="Post"]',
                    'div[role="button"]:has-text("Publier")',
                    'div[role="button"]:has-text("Post")',
                    'button:has-text("Publier")',
                    'button:has-text("Post")',
                ], timeout=5000)
                if post_btn:
                    await post_btn.click()
                    await asyncio.sleep(5)
                    await context.storage_state(path=session_file)
                    await browser.close()
                    return {"ok": True}
                await asyncio.sleep(2)

            await browser.close()
            return {"ok": False, "error": "Bouton Publier introuvable après 4 tentatives"}

        except Exception as e:
            try: await browser.close()
            except: pass
            return {"ok": False, "error": f"Erreur Facebook: {str(e)}"}

# ── TikTok ────────────────────────────────────────────────────────────────────
def _image_to_video(raw: bytes, seconds: int = 6) -> Optional[str]:
    """Image fixe → MP4 H.264 de quelques secondes (None si ffmpeg absent ou échec)."""
    if not HAS_VIDGEN:
        return None
    stem = COVERS_DIR / f"tiktok_{uuid.uuid4().hex}"
    img_path, vid_path = stem.with_suffix(".img"), stem.with_suffix(".mp4")
    img_path.write_bytes(raw)
    try:
        r = subprocess.run([
            imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loop", "1", "-i", str(img_path),
            "-t", str(seconds), "-r", "30", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", str(vid_path),
        ], capture_output=True, timeout=120)
        return str(vid_path) if r.returncode == 0 and vid_path.exists() else None
    except Exception:
        return None
    finally:
        img_path.unlink(missing_ok=True)

async def post_tiktok_playwright(text: str, image_base64: Optional[str] = None) -> dict:
    """
    TikTok exige un fichier vidéo. Si image_base64 contient une vidéo (.webm/.mp4),
    elle est uploadée. Sinon on crée une vidéo texte simple (image fixe).
    """
    if not HAS_PLAYWRIGHT:
        return {"ok": False, "error": "playwright non installé"}
    session_file = str(SESSIONS_DIR / "tiktok_session.json")
    has_session = os.path.exists(session_file)

    # Préparer le fichier vidéo à uploader
    video_path: Optional[str] = None
    tmp_created = False
    if image_base64:
        try:
            raw = base64.b64decode(image_base64.split(",")[-1])
            if image_base64.startswith("data:image"):
                video_path = _image_to_video(raw)  # TikTok n'accepte que des vidéos
            else:
                ext = "mp4" if image_base64.startswith("data:video/mp4") else "webm"
                video_path = str(COVERS_DIR / f"tiktok_{uuid.uuid4().hex}.{ext}")
                Path(video_path).write_bytes(raw)
            tmp_created = video_path is not None
        except Exception as e:
            print(f"TikTok: préparation du média impossible: {type(e).__name__}")
            video_path = None

    async with _profile_lock("tiktok"), async_playwright() as p:
        # Toujours visible (TikTok repère le mode invisible) ; profil persistant = session gardée.
        context = browser = await _open_profile(p, "tiktok", headless=False)
        page = context.pages[0] if context.pages else await context.new_page()

        try:
            # La page d'upload renvoie vers /login si la session a expiré.
            await page.goto("https://www.tiktok.com/creator-center/upload?lang=fr",
                            wait_until="domcontentloaded")
            await asyncio.sleep(5)

            if not await _ensure_logged_in(page, context, session_file, "TikTok"):
                await browser.close()
                if tmp_created and video_path: Path(video_path).unlink(missing_ok=True)
                return _session_expired("TikTok")
            if "upload" not in page.url:
                await page.goto("https://www.tiktok.com/creator-center/upload?lang=fr",
                                wait_until="domcontentloaded")
                await asyncio.sleep(5)

            # Upload vidéo
            if video_path:
                upload_input = await _find_first(page, [
                    'input[type="file"][accept*="video"]',
                    'input[type="file"]',
                ], timeout=10000)
                if upload_input:
                    await upload_input.set_input_files(video_path)
                    print("✓ TikTok: vidéo en cours d'upload...")
                    # Attendre que l'upload soit traité (barre de progression disparaît)
                    await asyncio.sleep(8)
                    # Attendre la disparition du loader
                    try:
                        await page.wait_for_selector('.upload-progress', state="hidden", timeout=30000)
                    except Exception:
                        await asyncio.sleep(10)
                else:
                    await browser.close()
                    if tmp_created and video_path: Path(video_path).unlink(missing_ok=True)
                    return {"ok": False, "error": "Bouton upload TikTok introuvable"}
            else:
                await browser.close()
                return {"ok": False, "error": "TikTok requiert une vidéo. Génère une vidéo dans l'onglet Vidéos IA."}

            # Remplir la légende
            caption_selectors = [
                '[data-testid="caption-content-text"]',
                '.DraftEditor-editorContainer [data-text="true"]',
                '.public-DraftEditor-content',
                '[contenteditable="true"][data-contents="true"]',
                'div[contenteditable="true"]',
            ]
            caption_box = await _find_first(page, caption_selectors, timeout=8000)
            if caption_box:
                await caption_box.click()
                await asyncio.sleep(0.5)
                await page.keyboard.type(text[:2200], delay=20)
                await asyncio.sleep(1.5)

            # Bouton Publier avec retry
            for attempt in range(5):
                post_btn = await _find_first(page, [
                    '[data-e2e="post_video_button"]',
                    'button:has-text("Publier")',
                    'button:has-text("Post")',
                    'button:has-text("Submit")',
                    'button[type="submit"]',
                ], timeout=5000)
                if post_btn:
                    is_disabled = await post_btn.get_attribute("disabled")
                    if is_disabled is None:  # not disabled
                        await post_btn.click()
                        await asyncio.sleep(6)
                        await context.storage_state(path=session_file)
                        await browser.close()
                        if tmp_created and video_path: Path(video_path).unlink(missing_ok=True)
                        return {"ok": True}
                await asyncio.sleep(3)
                print(f"TikTok: tentative {attempt+1}/5 bouton publier...")

            await browser.close()
            if tmp_created and video_path: Path(video_path).unlink(missing_ok=True)
            return {"ok": False, "error": "Bouton Publier TikTok introuvable après 5 tentatives"}

        except Exception as e:
            try: await browser.close()
            except: pass
            if tmp_created and video_path:
                try: Path(video_path).unlink(missing_ok=True)
                except: pass
            return {"ok": False, "error": f"Erreur TikTok: {str(e)}"}

# ── Routes ────────────────────────────────────────────────────────────────────
from fastapi.responses import HTMLResponse

@app.get("/", response_class=HTMLResponse)
def root():
    q = load_queue()
    pending = len([i for i in q if i.get("status") == "pending"])
    done = len([i for i in q if i.get("status") == "done"])
    return f"""<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><title>BookAutomator Social Server</title>
<style>
  body{{font-family:system-ui,sans-serif;background:#0d0d14;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}}
  .card{{background:#1a1a2e;border:1px solid #2d2d4a;border-radius:16px;padding:40px;max-width:480px;width:100%;text-align:center}}
  h1{{color:#a78bfa;margin:0 0 8px}}
  .badge{{display:inline-block;padding:4px 12px;border-radius:20px;font-size:13px;margin:4px}}
  .ok{{background:#14532d;color:#86efac}}.warn{{background:#451a03;color:#fdba74}}
  .stat{{display:flex;justify-content:space-around;margin:24px 0;gap:12px}}
  .stat div{{background:#0d0d14;border-radius:12px;padding:16px;flex:1}}
  .stat .n{{font-size:28px;font-weight:700;color:#a78bfa}}
  .stat .l{{font-size:12px;color:#64748b;margin-top:4px}}
  a{{color:#818cf8;text-decoration:none;font-size:14px}}
  a:hover{{color:#a78bfa}}
</style></head>
<body><div class="card">
  <h1>📚 BookAutomator</h1>
  <p style="color:#64748b;margin:0 0 20px">Serveur de publication sociale · Port 8001</p>
  <span class="badge ok">✓ En ligne</span>
  <span class="badge {'ok' if HAS_INSTA else 'warn'}">{'✓ Instagram' if HAS_INSTA else '⚠ instagrapi manquant'}</span>
  <span class="badge {'ok' if HAS_PLAYWRIGHT else 'warn'}">{'✓ Playwright' if HAS_PLAYWRIGHT else '⚠ playwright manquant'}</span>
  <div class="stat">
    <div><div class="n">{pending}</div><div class="l">En attente</div></div>
    <div><div class="n">{done}</div><div class="l">Postés</div></div>
  </div>
  <a href="http://localhost:3001/autopost">→ Ouvrir Studio Social</a><br><br>
  <a href="/docs" style="font-size:12px;color:#475569">API docs (FastAPI)</a>
</div></body></html>"""

@app.get("/api/book/status")
def status():
    q = load_queue()
    return {
        "status": "online",
        "queue_count": len([i for i in q if i.get("status") == "pending"]),
        "has_instagrapi": HAS_INSTA,
        "has_playwright": HAS_PLAYWRIGHT,
        "posted_today": len([i for i in q if i.get("status") == "done" and i.get("posted_at", "").startswith(datetime.now().strftime("%Y-%m-%d"))]),
    }

@app.post("/api/book/post")
async def post_now(req: PostRequest):
    results = {}
    adopt_legacy_credentials(req.credentials)  # compat ancien client ; jamais utilisé directement
    text = req.text
    img = req.image_base64
    platforms = req.platforms

    for p in platforms:
        if p == "instagram":
            c = get_credential("instagram")
            if HAS_INSTA and c.get("username") and c.get("password"):
                results["instagram"] = post_instagram(text, c["username"], c["password"], img)
            else:  # jamais publier ailleurs à la place d'Instagram
                results["instagram"] = {"ok": False, "error": "Instagram non configuré (identifiants ou instagrapi manquants)"}

        elif p == "tiktok":
            if HAS_PLAYWRIGHT:
                results["tiktok"] = await post_tiktok_playwright(text, img)
            else:
                results["tiktok"] = {"ok": False, "error": "playwright requis: pip install playwright"}

        elif p == "twitter":
            if HAS_PLAYWRIGHT:
                results["twitter"] = await post_twitter_playwright(text)
            else:
                results["twitter"] = {"ok": False, "error": "playwright requis"}

        elif p == "facebook":
            if HAS_PLAYWRIGHT:
                results["facebook"] = await post_facebook_playwright(text, img)
            else:
                results["facebook"] = {"ok": False, "error": "playwright requis"}

    return {"results": results, "ok": all(r.get("ok") for r in results.values())}

@app.get("/api/book/queue")
def get_queue(status: str = "all"):
    q = load_queue()
    if status != "all":
        q = [i for i in q if i.get("status") == status]
    return [_public(i) for i in q]

@app.post("/api/book/queue")
def add_to_queue(item: QueueItem):
    adopt_legacy_credentials(item.credentials)  # la file ne stocke plus d'identifiants
    q = load_queue()
    entry = {
        "id": str(uuid.uuid4()),
        "title": item.title,
        "text": item.text,
        "platforms": item.platforms,
        "image_base64": item.image_base64,
        "scheduled_at": item.scheduled_at,
        "status": "pending",
        "created_at": datetime.now().isoformat(),
        "posted_at": None,
        "results": {}
    }
    q.insert(0, entry)
    save_queue(q)
    return {"id": entry["id"], "queue_count": len([i for i in q if i["status"] == "pending"])}

@app.delete("/api/book/queue/{item_id}")
def delete_from_queue(item_id: str):
    q = [i for i in load_queue() if i["id"] != item_id]
    save_queue(q)
    return {"ok": True}

@app.get("/api/book/history")
def get_history():
    return [_public(i) for i in load_queue() if i.get("status") == "done"]

def _is_due(item: dict, now: datetime) -> bool:
    """Sans date : publiable à la main. Date illisible : jamais publiée automatiquement."""
    s = item.get("scheduled_at")
    if not s:
        return True
    try:
        return datetime.fromisoformat(s) <= now
    except ValueError:
        return False

@app.post("/api/book/post-next")
async def post_next_in_queue(item_id: Optional[str] = None):
    q = load_queue()
    if item_id:
        item = next((i for i in q if i["id"] == item_id and i["status"] == "pending"), None)
        if not item:
            return {"ok": False, "message": "Post introuvable ou déjà traité"}
    else:
        # La file est rangée du plus récent au plus ancien (insert(0)) : on prend le plus ancien dont l'heure est venue.
        now = datetime.now()
        item = next((i for i in reversed(q) if i["status"] == "pending" and _is_due(i, now)), None)
        if not item:
            return {"ok": False, "message": "Rien à publier maintenant (file vide ou posts programmés plus tard)"}
    # Statut transitoire : le minuteur ne relance pas une publication en cours (plus de double post).
    item["status"] = "posting"
    save_queue(q)
    req = PostRequest(
        text=item["text"],
        platforms=item["platforms"],
        image_base64=item.get("image_base64"),
    )
    try:
        result = await post_now(req)
    except Exception as e:
        result = {"ok": False, "results": {}, "error": str(e)}
    q = load_queue()  # relire : la file a pu changer pendant la publication
    for i2 in q:
        if i2["id"] == item["id"]:
            i2["status"] = "done" if result.get("ok") else "error"
            i2["posted_at"] = datetime.now().isoformat()
            i2["results"] = result.get("results", {})
    save_queue(q)
    return result

# ── Identifiants (trousseau OS) — aucun secret n'est jamais renvoyé ────────────
@app.get("/api/credentials")
def list_credentials():
    platforms = {}
    for p in CRED_FIELDS:
        c = get_credential(p)
        platforms[p] = {"connected": bool(c)}
        if p == "instagram" and c.get("username"):
            platforms[p]["account"] = c["username"]
    for p in SESSION_PLATFORMS:
        platforms[p] = {"connected": (SESSIONS_DIR / f"{p}_session.json").exists()}
    return {"keyring": HAS_KEYRING, "platforms": platforms}

@app.put("/api/credentials/{platform}")
async def put_credential(platform: str, request: Request):
    if not is_valid_platform(platform):
        return JSONResponse({"ok": False, "error": "plateforme inconnue"}, status_code=400)
    try:
        data = await request.json()
        clean = set_credential(platform, data)
    except KeyringUnavailable as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=503)
    except ValueError as e:  # inclut JSON invalide
        return JSONResponse({"ok": False, "error": str(e) or "format invalide"}, status_code=400)
    except Exception as e:
        print(f"keyring écriture {platform}: {type(e).__name__}")
        return JSONResponse({"ok": False, "error": "écriture dans le trousseau impossible"}, status_code=500)
    out = {"ok": True, "connected": True}
    if platform == "instagram":
        out["account"] = clean["username"]
    return out

@app.delete("/api/credentials/{platform}")
def remove_credential(platform: str):
    if not is_valid_platform(platform):
        return JSONResponse({"ok": False, "error": "plateforme inconnue"}, status_code=400)
    try:
        delete_credential(platform)
    except KeyringUnavailable as e:
        return JSONResponse({"ok": False, "error": str(e)}, status_code=503)
    return {"ok": True}

# ── Scheduler (vérifie la file toutes les minutes) ────────────────────────────
def run_scheduler():
    import requests
    while True:
        time.sleep(60)
        try:
            q = load_queue()
            now = datetime.now()
            # Plus ancien d'abord ; seuls les posts programmés partent tout seuls.
            for item in reversed(q):
                if item["status"] == "pending" and item.get("scheduled_at") and _is_due(item, now):
                    requests.post("http://localhost:8001/api/book/post-next",
                                  params={"item_id": item["id"]}, timeout=600)
                    break
        except Exception as e:
            print(f"Scheduler error: {e}")

# ── Login session initializer (run once per platform) ─────────────────────────
@app.post("/api/login/{platform}")
async def login_platform(platform: str):
    """Lance le navigateur pour que l'utilisateur se connecte une fois."""
    if not HAS_PLAYWRIGHT:
        return {"ok": False, "error": "playwright non installé"}

    # Pages qui redirigent ailleurs si on est déjà connecté (TikTok, X) ou affichent le formulaire sinon (Facebook).
    urls = {"tiktok": "https://www.tiktok.com/login", "twitter": "https://x.com/i/flow/login",
            "facebook": "https://www.facebook.com/", "instagram": "https://www.instagram.com/accounts/login/"}
    if platform not in urls:
        return JSONResponse({"ok": False, "error": "plateforme inconnue"}, status_code=400)
    session_file = str(SESSIONS_DIR / f"{platform}_session.json")
    if _profile_lock(platform).locked():  # un 2e clic attendrait 4 min 30 derrière le 1er
        return {"ok": False, "message": "Une fenêtre de connexion (ou une publication) est déjà ouverte : termine-la d'abord."}

    async with _profile_lock(platform), async_playwright() as pw:
        context = await _open_profile(pw, platform, headless=False)
        page = context.pages[0] if context.pages else await context.new_page()
        try:
            await page.goto(urls[platform], wait_until="domcontentloaded")
            await asyncio.sleep(3)
            print(f"{platform}: fenêtre ouverte — connexion détectée automatiquement (4 min 30 max).")
            ok = await _is_logged_in(page) or await _wait_logged_in(page)
            if ok:
                await context.storage_state(path=session_file)  # marque « connecté » + copie des cookies
        except Exception as e:
            ok = False
            print(f"{platform}: connexion interrompue ({type(e).__name__})")
        finally:
            try: await context.close()
            except Exception: pass
    if ok:
        return {"ok": True, "message": f"Session {platform} sauvegardée"}
    return {"ok": False, "message": "Connexion non détectée (fenêtre fermée ou délai de 4 min 30 dépassé) : réessaie."}

# ── Générateur vidéo HD (imageio + Pillow) ────────────────────────────────────
@app.get("/api/book/wan-status")
def wan_status():
    return {
        "has_local_gpu": HAS_WAN_LOCAL,
        "has_gradio_client": HAS_GRADIO,
        "model_loaded": _wan_pipe is not None,
        "available": HAS_WAN_LOCAL or HAS_GRADIO,
    }

@app.post("/api/book/generate-video")
async def generate_video_hd(req: VideoGenRequest):
    if not HAS_VIDGEN:
        return JSONResponse(
            {"error": "Installe: pip install imageio imageio-ffmpeg Pillow numpy"},
            status_code=503
        )

    thm = THEME_COLORS.get(req.theme, THEME_COLORS["dark"])
    W, H = FORMAT_SIZES.get(req.format, (540, 960))
    FPS = 30
    TRANS = int(FPS * 0.4)

    # Charger couverture
    cover = None
    if req.cover_base64:
        cover = _load_cover(req.cover_base64, int(W * 0.55), int(W * 0.88))

    # ── Fond vidéo : priorité Wan2.1 > Pexels > Gradient ─────────────────────
    bg_frames: list = []

    def _extract_bg_frames(vid_bytes: bytes, max_frames: int = 300) -> list:
        """Extrait les frames d'une vidéo bytes → list[PIL.Image]."""
        tmp = COVERS_DIR / f"bg_{uuid.uuid4().hex}.mp4"
        tmp.write_bytes(vid_bytes)
        frames = []
        try:
            reader = imageio.get_reader(str(tmp))
            vfps = reader.get_meta_data().get("fps", 25)
            for i, fr in enumerate(reader):
                if i % max(1, int(vfps // 8)) == 0:
                    frames.append(Image.fromarray(fr))
                if len(frames) >= max_frames: break
            reader.close()
        except Exception as e:
            print(f"extract frames: {e}")
        finally:
            tmp.unlink(missing_ok=True)
        return frames

    # 1. Wan2.1 (IA générative — fond unique)
    if req.use_wan and (HAS_WAN_LOCAL or HAS_GRADIO or HF_TOKEN):
        print("🎬 Génération fond Wan2.1…")
        wan_bytes = await generate_wan_video_bytes(
            req.book_category, "teaser", req.theme, req.format
        )
        if wan_bytes:
            bg_frames = _extract_bg_frames(wan_bytes, 300)
            print(f"✓ Wan2.1 : {len(bg_frames)} frames extraites")

    # 2. Pexels (si pas de Wan2.1 ou échec) — clé lue dans le trousseau
    if req.pexels_key:
        adopt_legacy_credentials({"pexels_key": req.pexels_key})  # compat ancien client
    pexels_key = get_credential("pexels").get("api_key")
    if not bg_frames and pexels_key:
        try:
            import requests as rq
            cat = (req.book_category or "").lower()
            query = next((v for k,v in PEXELS_QUERIES.items() if k in cat),
                         "cinematic dramatic landscape")
            orient = "portrait" if req.format == "portrait" else "landscape"
            pex = rq.get(
                f"https://api.pexels.com/videos/search?query={query}&per_page=5&orientation={orient}",
                headers={"Authorization": pexels_key}, timeout=10
            ).json()
            if pex.get("videos"):
                files = pex["videos"][0]["video_files"]
                f = sorted([x for x in files if x["width"] <= 1280], key=lambda x: -x["width"])
                if f:
                    vid_bytes = rq.get(f[0]["link"], timeout=40).content
                    bg_frames = _extract_bg_frames(vid_bytes)
                    print(f"✓ Pexels : {len(bg_frames)} frames")
        except Exception as e:
            print(f"Pexels: {e}")

    # Générer les frames
    frames_out = []
    gf = 0
    for slide in req.slides:
        dur = float(slide.get("duration", 3))
        tf = int(dur * FPS)
        for f in range(tf):
            p = f / max(1, tf)
            fi = min(1.0, f / TRANS) if f < TRANS else 1.0
            fo = min(1.0, (tf - f) / TRANS) if f > tf - TRANS else 1.0
            fade = min(fi, fo)
            frame = _render_frame(slide, W, H, thm, bg_frames, gf, cover, p, fade)
            frames_out.append(frame)
            gf += 1

    # Écrire MP4 sans audio
    vid_path = COVERS_DIR / f"vid_{uuid.uuid4().hex}.mp4"
    try:
        w = imageio.get_writer(
            str(vid_path), fps=FPS, codec="libx264",
            quality=9, macro_block_size=None,
            ffmpeg_params=["-pix_fmt", "yuv420p", "-preset", "fast"]
        )
        for fr in frames_out:
            w.append_data(fr)
        w.close()

        # Ajouter musique si fournie
        if req.music_base64:
            try:
                mus_data = base64.b64decode(req.music_base64.split(",")[-1])
                mus_path = COVERS_DIR / f"mus_{uuid.uuid4().hex}.flac"
                mus_path.write_bytes(mus_data)
                out_path = COVERS_DIR / f"final_{uuid.uuid4().hex}.mp4"
                total_dur = sum(float(s.get("duration", 3)) for s in req.slides)
                ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
                subprocess.run([
                    ffmpeg, "-y",
                    "-i", str(vid_path),
                    "-i", str(mus_path),
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                    "-t", str(total_dur), "-shortest",
                    str(out_path)
                ], capture_output=True, timeout=180)
                vid_path.unlink(missing_ok=True)
                mus_path.unlink(missing_ok=True)
                vid_path = out_path
            except Exception as e:
                print(f"Mix audio: {e}")

        data = vid_path.read_bytes()
        vid_path.unlink(missing_ok=True)
        return Response(content=data, media_type="video/mp4",
                        headers={"Content-Disposition": "inline; filename=video.mp4"})
    except Exception as e:
        try: vid_path.unlink(missing_ok=True)
        except: pass
        return JSONResponse({"error": str(e)}, status_code=500)

# ── Start ─────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    print("\n" + "═"*55)
    print("  BookAutomator — Serveur de publication sociale")
    print("═"*55)
    print(f"  ✓ Instagram (instagrapi): {'OK' if HAS_INSTA else 'NON INSTALLÉ'}")
    print(f"  ✓ TikTok/Twitter/Facebook (playwright): {'OK' if HAS_PLAYWRIGHT else 'NON INSTALLÉ'}")
    print("  📌 Ouvre http://localhost:3001 → Studio Social")
    print("═"*55 + "\n")

    # Publication interrompue par un arrêt : on ne sait pas si elle est partie, on ne la relance pas.
    _q = load_queue()
    if any(i.get("status") == "posting" for i in _q):
        for i in _q:
            if i.get("status") == "posting":
                i["status"], i["results"] = "error", {"_": {"ok": False, "error": "Interrompu par un arrêt du serveur : vérifie le réseau puis reprogramme"}}
        save_queue(_q)
    threading.Thread(target=run_scheduler, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=8001)
