"""Measure the sound of a film. Reads a JSON job on stdin, writes JSON on stdout. Works on the processor and needs no model.
Job: { film: 48 kHz wav, lines: [wav, ...] }. Called by sound.mjs."""
import json
import sys

import numpy as np
import soundfile as sf
from scipy.linalg import lstsq
from scipy.signal import butter, fftconvolve, resample_poly, sosfiltfilt

RATE = 16000
HOP = 0.05
BAND = butter(4, [250, 4000], 'bandpass', fs=RATE, output='sos')  # where speech is understood


def db(power):
    return round(float(10 * np.log10(max(power, 1e-12))), 1)


def mono(x):
    return x.mean(axis=1) if x.ndim > 1 else x


def at16(x, rate):
    if rate == RATE:
        return x
    g = np.gcd(rate, RATE)
    return resample_poly(x, RATE // g, rate // g).astype(np.float32)


def frames(x, rate, sec=HOP):
    n = max(1, int(rate * sec))
    k = len(x) // n
    return x[:k * n].reshape(k, n)


def spans(mask, step):
    """True stretches of a list, as [from, to] in seconds."""
    d = np.diff(np.concatenate([[0], mask.astype(int), [0]]))
    return [[round(a * step, 2), round(b * step, 2)] for a, b in zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1))]


def limit(x, rate):
    """Stretches in which many samples sit at the very top of the scale. A single peak is no distortion."""
    top = np.abs(x if x.ndim == 1 else np.abs(x).max(axis=1))
    return [round(i * 0.1, 1) for i in np.flatnonzero((frames(top, rate, 0.1) >= 0.99).sum(axis=1) >= 8)]


def speech(y):
    """The parts of one recording in which somebody speaks, as a mask over 50 ms frames."""
    p = (frames(y, RATE) ** 2).mean(axis=1)
    return p > max(p.max() * 10 ** -2.8, 1e-8) if len(p) else p > 0


def place(film, energy, line, taken):
    """Where a recording lies in the film, and how surely (1 = the film holds exactly this there). The recording itself is known, so it is found by its shape, not by listening."""
    if len(line) > len(film) or not np.any(line):
        return None, 0.0
    hit = fftconvolve(film, line[::-1], mode='valid')
    local = np.maximum(energy[len(line):] - energy[:-len(line)], 1e-6)[:len(hit)]
    score = np.abs(hit) / np.sqrt(local * float(line @ line))
    for a, b in taken:  # the same recording twice is two places
        score[max(0, a - len(line) // 2):b] = 0
    k = int(score.argmax())
    return k, float(score[k])


def split(film, line, k):
    """Take the known voice out of the film; what is left is music, ambience and effects. A short filter undoes the small changes of the export."""
    n = 12
    want = film[k:k + len(line)]
    pad = np.concatenate([np.zeros(n, np.float32), line, np.zeros(n, np.float32)])
    a = np.stack([pad[n + j:n + j + len(line)] for j in range(-n, n + 1)], axis=1)
    few = slice(None, None, max(1, len(line) // 60000))
    fit = lstsq(a[few], want[few], cond=1e-4)[0]
    voice = a @ fit
    return voice, want - voice


def holes(film, line, k, on):
    """Stretches of a recording that are not in the film although the rest of it is: a voice that was cut off."""
    n = int(RATE * 0.3)
    want = film[k:k + len(line)]
    m = np.repeat(on, int(RATE * HOP))
    part = []
    for i in range(0, len(m) - n + 1, n):
        a = line[i:i + n]
        part.append(float(want[i:i + n] @ a) / float(a @ a) if m[i:i + n].mean() > 0.5 else np.nan)
    p = np.array(part)
    if np.isnan(p).all():
        return []
    # A pause between two missing pieces belongs to them.
    gone = [bool(v < 0.25 * np.nanmax(p)) for v in p]
    for i, v in enumerate(p):
        if np.isnan(v) and i and gone[i - 1]:
            gone[i] = True
    return [[a, b] for a, b in spans(np.array(gone), 0.3) if b - a >= 0.5]


def main():
    job = json.load(sys.stdin)
    x, rate = sf.read(job['film'], dtype='float32')
    level = 10 * np.log10(np.maximum((frames(mono(x), rate) ** 2).mean(axis=1), 1e-12))
    out = {'sec': round(len(x) / rate, 3), 'limit': limit(x, rate), 'dead': spans(level < -60, HOP), 'lines': []}
    film = sosfiltfilt(BAND, at16(mono(x), rate)).astype(np.float32)
    energy = np.concatenate([[0], np.cumsum(film.astype(np.float64) ** 2)])
    taken = {}
    for f in job['lines']:
        raw, r = sf.read(f, dtype='float32')
        wide = at16(mono(raw), r)
        line = sosfiltfilt(BAND, wide).astype(np.float32)
        on = speech(line)
        said = spans(on, HOP)
        k, sure = place(film, energy, line, taken.get(f, []))
        one = {'sure': round(sure, 2), 'limit': limit(raw, r), 'sec': round(len(line) / RATE, 3)}
        if k is not None and sure >= 0.2 and said:
            taken.setdefault(f, []).append((k, k + len(line)))
            voice, rest = split(film, line, k)
            m = np.repeat(on, int(RATE * HOP))
            v, q = voice[:len(m)][m], rest[:len(m)][m]
            at = k / RATE
            one.update(at=round(at, 3), start=round(at + said[0][0], 2), end=round(at + said[-1][1], 2), voice=db((v ** 2).mean()), rest=db((q ** 2).mean()),
                       gone=[[round(at + a, 2), round(min(at + b, at + said[-1][1]), 2)] for a, b in holes(film, line, k, on)],
                       pauses=[[round(at + a[1], 2), round(at + b[0], 2)] for a, b in zip(said, said[1:])])
        out['lines'].append(one)
    json.dump(out, sys.stdout)


main()
