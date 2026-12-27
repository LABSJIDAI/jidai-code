#!/usr/bin/env python3
"""Makes the app's six sounds: soft and dry, like the clicks a gecko talks with. Writes own/apps/desktop/assets/sounds/*.wav.

    python3 app/sounds.py

A click is a short tone that falls a little and dies away at once, with a breath of noise at its start. The tokay is named after its
call, two clicks of which the second is higher; that is what "finished" sounds like. The rest is built from the same click, so that the
six belong together and can be told apart by their number of clicks and where they go, not by loudness.
"""
import math
import random
import struct
import wave
from pathlib import Path

OUT = Path(__file__).resolve().parent / "own/apps/desktop/assets/sounds"
RATE = 44_100
PEAK = 0.21


def click(freq, fall=0.86, length=0.085, body=0.35, breath=0.10, seed=1):
    """One click: `freq` slides to `freq * fall`, with an octave below it (`body`) that makes it wooden instead of shrill."""
    noise, n, phase, out, last = random.Random(seed), int(RATE * length), 0.0, [], 0.0
    for i in range(n):
        t = i / RATE
        phase += 2 * math.pi * freq * (fall + (1 - fall) * math.exp(-t * 70)) / RATE
        rise = min(1.0, t / 0.0025)
        tone = math.sin(phase) * math.exp(-t * 62) + body * math.sin(phase / 2) * math.exp(-t * 40)
        last += 0.35 * (noise.uniform(-1, 1) - last)
        out.append(rise * (tone + breath * last * math.exp(-t * 420)) * min(1.0, (n - i) / 260))
    return out


# When, in seconds; how high; how loud. In the order of the settings page.
SOUNDS = {
    "finished": [(0.0, 620, 0.8), (0.125, 930, 1.0)],
    "needs-you": [(0.0, 700, 0.75), (0.11, 700, 0.85), (0.22, 1050, 1.0)],
    "permission": [(0.0, 540, 1.0), (0.15, 540, 1.0)],
    "failed": [(0.0, 520, 1.0), (0.14, 350, 0.9)],
    "broken-promise": [(0.0, 880, 0.9), (0.075, 587, 0.9), (0.24, 392, 1.0)],
    "message": [(0.0, 830, 0.8)],
}


def render(notes):
    length = max(at for at, _, _ in notes) + 0.26
    track = [0.0] * int(RATE * length)
    for i, (at, freq, loud) in enumerate(notes):
        start = int(at * RATE)
        for k, v in enumerate(click(freq, length=0.17 if freq < 500 else 0.12, seed=i + 1)):
            track[start + k] += v * loud
        # The room it is in: one quiet, dull answer.
        for k, v in enumerate(click(freq * 0.995, length=0.12, breath=0, seed=9)):
            track[start + int(0.031 * RATE) + k] += v * loud * 0.13
    top = max(abs(v) for v in track)
    return [v / top * PEAK for v in track]


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, notes in SOUNDS.items():
        with wave.open(str(OUT / f"{name}.wav"), "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(RATE)
            f.writeframes(b"".join(struct.pack("<h", round(v * 32767)) for v in render(notes)))
    print(f"{len(SOUNDS)} sounds in {OUT}")
