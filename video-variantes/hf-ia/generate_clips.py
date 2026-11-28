"""Anime chaque illustration en vrai plan vidéo via un Space Hugging Face gratuit
(ZeroGPU). Le jeton de la CLI `hf auth login` est lu par huggingface_hub lui-même.

Usage : python video-variantes/hf-ia/generate_clips.py   -> clips/s{i}.mp4
"""
import pathlib
import shutil
import sys

from gradio_client import Client, handle_file

HERE = pathlib.Path(__file__).resolve().parent
DEMO = HERE.parent.parent / "video-remotion" / "public" / "demo"
OUT = HERE / "clips"
NEGATIVE = "blurry, distorted face, text, watermark, logo, low quality, morphing, extra limbs"
PROMPTS = [
    "cinematic slow push-in, a young woman in a cap stands in a dim vintage train corridor, "
    "her eyes move, light flickers through the windows, dust floating, train gently swaying",
    "cinematic slow dolly forward down a dark empty train corridor at night, ceiling lamps flicker, "
    "rain streaks on the windows, train swaying, eerie atmosphere",
    "close-up of a hand slowly turning a page of an old logbook under a warm lamp in a night train, "
    "jasmine flowers by the window move slightly, warm flickering light, cinematic",
]


def wan22(img: pathlib.Path, prompt: str) -> str:
    c = Client("zerogpu-aoti/wan2-2-fp8da-aoti-faster", verbose=False)
    video, _seed = c.predict(
        input_image=handle_file(str(img)), prompt=prompt, steps=6, negative_prompt=NEGATIVE,
        duration_seconds=5, guidance_scale=1, guidance_scale_2=1, seed=42, randomize_seed=False,
        api_name="/generate_video",
    )
    return video["video"] if isinstance(video, dict) else video


def wan21(img: pathlib.Path, prompt: str) -> str:
    c = Client("multimodalart/wan2-1-fast", verbose=False)
    video, _seed = c.predict(
        input_image=handle_file(str(img)), prompt=prompt, height=480, width=832,
        negative_prompt=NEGATIVE, duration_seconds=5, guidance_scale=1, steps=4, seed=42,
        randomize_seed=False, api_name="/generate_video",
    )
    return video["video"] if isinstance(video, dict) else video


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for i, prompt in enumerate(PROMPTS):
        target = OUT / f"s{i}.mp4"
        if target.exists():
            print(target.name, "déjà là")
            continue
        img = DEMO / f"s{i}.jpg"
        for name, fn in (("wan2.2", wan22), ("wan2.1-fast", wan21)):
            try:
                path = fn(img, prompt)
                shutil.copy(path, target)
                print(target.name, "OK via", name, flush=True)
                break
            except Exception as ex:  # quota, file d'attente, Space en pause : on essaie le suivant
                print(target.name, name, "échec :", type(ex).__name__, str(ex)[:200], flush=True)
        else:
            sys.exit(f"aucun Space n'a produit {target.name}")


if __name__ == "__main__":
    main()
