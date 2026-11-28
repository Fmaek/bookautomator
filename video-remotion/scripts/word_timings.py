"""Horodatage mot à mot des narrations (faster-whisper, CPU, gratuit).

Le texte affiché reste celui du livre : on n'emprunte à Whisper que les temps,
alignés lettre à lettre (difflib) pour survivre aux écarts de transcription.

Usage : python scripts/word_timings.py  -> écrit src/demo/words.json
"""
import difflib
import json
import pathlib
import re

from faster_whisper import WhisperModel

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCENES = json.loads((ROOT / "src" / "demo" / "scenes.json").read_text(encoding="utf-8"))


def letters(s: str) -> str:
    return re.sub(r"\W", "", s.lower())


def align(text: str, heard: list) -> list[dict]:
    """Aligne lettre à lettre le texte du livre sur les mots entendus (Whisper
    découpe « s'engouffre » ou « Saint-Louis » autrement que le livre)."""
    # Temps de chaque lettre entendue, interpolé dans son mot.
    heard_chars, times = "", []
    for w in heard:
        ls = letters(w.word)
        for i, _ in enumerate(ls):
            times.append(w.start + (w.end - w.start) * i / max(len(ls), 1))
        heard_chars += ls
    book_words = text.split()
    book_chars = "".join(letters(w) for w in book_words)
    char_time: list[float | None] = [None] * len(book_chars)
    for a, b, n in difflib.SequenceMatcher(None, book_chars, heard_chars, autojunk=False).get_matching_blocks():
        for k in range(n):
            char_time[a + k] = times[b + k]
    # Lettres non reconnues : interpolation linéaire entre voisines connues.
    known = [i for i, t in enumerate(char_time) if t is not None]
    assert known, "aucune lettre alignée"
    for i, t in enumerate(char_time):
        if t is None:
            prev = max((k for k in known if k < i), default=None)
            nxt = min((k for k in known if k > i), default=None)
            if prev is None:
                char_time[i] = char_time[nxt]
            elif nxt is None:
                char_time[i] = char_time[prev]
            else:
                char_time[i] = char_time[prev] + (char_time[nxt] - char_time[prev]) * (i - prev) / (nxt - prev)
    out, pos = [], 0
    for w in book_words:
        out.append({"text": w, "startMs": round(char_time[min(pos, len(char_time) - 1)] * 1000)})
        pos += len(letters(w))
    end = heard[-1].end
    for i, item in enumerate(out):
        item["endMs"] = out[i + 1]["startMs"] if i + 1 < len(out) else round(end * 1000)
    return out


def main():
    model = WhisperModel("small", device="cpu", compute_type="int8")
    result = []
    for scene in SCENES:
        audio = ROOT / "public" / scene["audioSrc"]
        segments, _ = model.transcribe(str(audio), language="fr", word_timestamps=True)
        heard = [w for s in segments for w in s.words]
        assert heard, f"aucun mot entendu dans {audio}"
        result.append(align(scene["narration"], heard))
        print(audio.name, len(heard), "mots entendus /", len(scene["narration"].split()), "dans le texte")
    (ROOT / "src" / "demo" / "words.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
