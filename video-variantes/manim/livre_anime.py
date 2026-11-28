"""Livre animé version Manim : une page de livre illustré.

Fond parchemin, illustration encadrée qui respire, texte de la narration qui
s'écrit à l'encre mot à mot, calé sur les horodatages Whisper (words.json).
Mêmes données que video-remotion/ (scenes.json + words.json + voix).

Rendu : manim -qm livre_anime.py LivreAnime   (1280×720, 30 i/s)
"""
import json
import pathlib
import subprocess

import numpy as np
from manim import (
    DOWN, LEFT, RIGHT, UP, Create, FadeIn, FadeOut, ImageMobject, Line, Rectangle, ValueTracker,
    Scene, Text, VGroup, Write, config, smooth,
)
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
DEMO = HERE.parent.parent / "video-remotion"
SCENES = json.loads((DEMO / "src/demo/scenes.json").read_text(encoding="utf-8"))
WORDS = json.loads((DEMO / "src/demo/words.json").read_text(encoding="utf-8"))
CACHE = HERE / "cache"

PAPER, INK, SEPIA, GOLD = "#efe3c8", "#2b2118", "#7a5c3a", "#b0802a"
FONT = "Georgia"
TAIL = 1.0
MAX_WORDS = 7
TEXT_WIDTH = 5.0  # unités Manim de la colonne de texte

config.background_color = PAPER


def audio_seconds(path: pathlib.Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(out.stdout.strip())


def pages_of(words: list[dict]) -> list[list[dict]]:
    """Une phrase par page, coupée en parts égales (même règle que Remotion)."""
    sentences: list[list[dict]] = []
    for i, w in enumerate(words):
        if i == 0 or words[i - 1]["text"][-1] in ".!?;:":
            sentences.append([])
        sentences[-1].append(w)
    pages = []
    for s in sentences:
        parts = -(-len(s) // MAX_WORDS)
        size = -(-len(s) // parts)
        pages += [s[k * size:(k + 1) * size] for k in range(parts)]
    return pages


def sepia_image(src: pathlib.Path, i: int) -> pathlib.Path:
    """Recadre le filigrane et vire légèrement au sépia, comme une gravure de livre."""
    CACHE.mkdir(exist_ok=True)
    out = CACHE / f"s{i}.png"
    img = Image.open(src).convert("RGB")
    w, h = img.size
    img = img.crop((int(w * 0.04), int(h * 0.04), int(w * 0.84), int(h * 0.9)))
    arr = np.asarray(img).astype(np.float32) / 255
    gray = arr.mean(axis=2, keepdims=True)
    tint = np.array([1.08, 0.95, 0.78], dtype=np.float32)
    mixed = np.clip(arr * 0.55 + gray * tint * 0.45, 0, 1)
    Image.fromarray((mixed * 255).astype(np.uint8)).save(out)
    return out


def layout_words(words: list[dict]) -> VGroup:
    """Place les mots en lignes alignées à gauche dans la colonne de texte."""
    mobs = [Text(w["text"], font=FONT, color=INK, font_size=34) for w in words]
    lines, line, width = [], [], 0.0
    for m in mobs:
        if line and width + m.width + 0.18 > TEXT_WIDTH:
            lines.append(line)
            line, width = [], 0.0
        line.append(m)
        width += m.width + 0.18
    lines.append(line)
    rows = VGroup(*[VGroup(*l).arrange(RIGHT, buff=0.18, aligned_edge=DOWN) for l in lines])
    rows.arrange(DOWN, buff=0.32, aligned_edge=LEFT)
    rows.move_to(RIGHT * 3.4 + DOWN * 0.1)
    return VGroup(*[m for row in rows for m in row])


def word_updater(clock: ValueTracker, w: dict, page_start: float, page_end: float):
    """Mot invisible avant son instant, doré pendant qu'il est dit, encre ensuite ;
    toute la page s'efface en 0,25 s quand la suivante arrive."""
    start, end = w["startMs"] / 1000, w["endMs"] / 1000

    def update(m: Text) -> None:
        t = clock.get_value()
        appear = min(max((t - start) / 0.15, 0), 1)
        leave = min(max((page_end - t) / 0.25, 0), 1)
        m.set_color(GOLD if start <= t < end else INK)
        m.set_opacity(appear * leave if page_start <= t else 0)

    return update


class LivreAnime(Scene):
    def construct(self) -> None:
        self.title_page()
        for i, scene in enumerate(SCENES):
            self.story_page(i, scene)
        self.end_page()

    def title_page(self) -> None:
        label = Text("CHAPITRE 1", font=FONT, color=SEPIA, font_size=26).shift(UP * 1.4)
        title = Text("Le dernier wagon", font=FONT, color=INK, font_size=72, weight="BOLD")
        rule = Line(LEFT * 2.6, RIGHT * 2.6, color=GOLD, stroke_width=3).next_to(title, DOWN, buff=0.4)
        book = Text("Le train de Saint-Louis", font=FONT, slant="ITALIC", color=SEPIA, font_size=30)
        book.next_to(rule, DOWN, buff=0.45)
        self.play(FadeIn(label, shift=DOWN * 0.2), run_time=0.8)
        self.play(Write(title), run_time=1.6, rate_func=smooth)
        self.play(Create(rule), FadeIn(book), run_time=0.8)
        self.wait(0.8)
        self.play(FadeOut(VGroup(label, title, rule, book), shift=UP * 0.3), run_time=0.5)

    def story_page(self, i: int, scene: dict) -> None:
        audio = DEMO / "public" / scene["audioSrc"]
        total = audio_seconds(audio) + TAIL
        photo = ImageMobject(str(sepia_image(DEMO / "public" / scene["imageSrc"], i)))
        photo.height = 3.8
        photo.move_to(LEFT * 3.4 + UP * 0.1).rotate((-1) ** i * 0.03)
        frame = Rectangle(width=photo.width + 0.3, height=photo.height + 0.3, color=SEPIA, stroke_width=4)
        frame.move_to(photo).rotate((-1) ** i * 0.03)
        folio = Text(f"— {i + 1} —", font=FONT, color=SEPIA, font_size=22).to_edge(DOWN, buff=0.35)

        # La page tourne : l'illustration glisse depuis la droite.
        self.play(
            FadeIn(photo, shift=LEFT * 1.2), Create(frame), FadeIn(folio), run_time=0.7, rate_func=smooth,
        )
        self.add_sound(str(audio))
        # L'illustration respire lentement pendant toute la scène.
        photo.add_updater(lambda m, dt: m.scale(1 + 0.006 * dt))

        # Les mots sont pilotés par l'horloge de la scène (updaters), pas par des play()
        # successifs : la durée reste exactement celle de la voix, sans dérive.
        clock = ValueTracker(0)
        clock.add_updater(lambda m, dt: m.increment_value(dt))
        pages = pages_of(WORDS[i])
        groups = []
        for k, page in enumerate(pages):
            mobs = layout_words(page)
            shown_until = pages[k + 1][0]["startMs"] / 1000 if k + 1 < len(pages) else total
            for w, m in zip(page, mobs):
                m.add_updater(word_updater(clock, w, page[0]["startMs"] / 1000, shown_until))
            groups.append(mobs)
        self.add(clock, *groups)
        self.wait(total)
        for g in groups:
            for m in g:
                m.clear_updaters()
        self.remove(clock, *groups)
        photo.clear_updaters()
        self.play(FadeOut(VGroup(frame, folio)), FadeOut(photo, shift=LEFT * 1.2), run_time=0.5)

    def end_page(self) -> None:
        head = Text("Fin du chapitre 1", font=FONT, color=INK, font_size=60, weight="BOLD").shift(UP * 0.4)
        tease = Text("À suivre…", font=FONT, slant="ITALIC", color=GOLD, font_size=40).next_to(head, DOWN, buff=0.5)
        sign = Text("LE TRAIN DE SAINT-LOUIS · BOOKAUTOMATOR", font=FONT, color=SEPIA, font_size=20)
        sign.to_edge(DOWN, buff=0.5)
        self.play(FadeIn(head, shift=UP * 0.2), run_time=0.7)
        self.play(Write(tease), run_time=1.0)
        self.play(FadeIn(sign), run_time=0.5)
        self.wait(1.8)
