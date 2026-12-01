#!/usr/bin/env python3
"""Render The Chop Shop's built-in sample chop kits.

Every sound here is synthesized from scratch (FM, additive, formant, Karplus-Strong, filtered noise),
so the kits are original and royalty-free. Output: public/kits/<kit>/<nn>.flac + public/kits/kits.json.
FLAC is lossless and has no encoder delay, so one-shots land exactly on the beat.

    python3 tools/chopkits.py            # needs numpy, scipy and ffmpeg
"""
import json, os, subprocess, tempfile, wave
import numpy as np
from scipy.signal import fftconvolve, butter, sosfilt

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'kits')
rng = np.random.default_rng(23)

# ---------------- helpers ----------------
def hz(m): return 440.0 * 2 ** ((m - 69) / 12)
NOTE = {n: i for i, n in enumerate(['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'])}
def m(name, octave): return 12 * (octave + 1) + NOTE[name]
def t_(dur): return np.arange(int(dur * SR)) / SR
def env(n, a=0.005, d=0.0, s=1.0, r=0.05, hold=None):
    """ADSR-ish envelope of n samples; release at the end."""
    out = np.ones(n) * s
    A, D, R = int(a * SR), int(d * SR), int(r * SR)
    if A: out[:A] = np.linspace(0, 1, A)
    if D: out[A:A + D] = np.linspace(1, s, min(D, max(0, n - A)))[:len(out[A:A + D])]
    if R and n > R: out[-R:] *= np.linspace(1, 0, R)
    return out
def expdec(n, tau): return np.exp(-np.arange(n) / (tau * SR))
def lp(x, f, order=2): return sosfilt(butter(order, min(f, SR / 2 - 100) / (SR / 2), 'low', output='sos'), x)
def hp(x, f, order=2): return sosfilt(butter(order, f / (SR / 2), 'high', output='sos'), x)
def bp(x, lo, hi, order=2): return sosfilt(butter(order, [lo / (SR / 2), min(hi, SR / 2 - 100) / (SR / 2)], 'band', output='sos'), x)
def pad(x, dur): n = int(dur * SR); return np.pad(x, (0, max(0, n - len(x))))[:max(n, len(x))]
def mix(*xs):
    n = max(len(x) for x in xs); o = np.zeros(n)
    for x in xs: o[:len(x)] += x
    return o
def at(x, sec, total=None):
    o = np.zeros(int(sec * SR) + len(x)); o[int(sec * SR):] += x
    return o if total is None else pad(o, total)
_IR = {}
def reverb(x, size=1.6, wet=0.25, bright=6000):
    key = (size, bright)
    if key not in _IR:
        n = int(size * SR); ir = rng.standard_normal(n) * np.exp(-np.arange(n) / (size * SR / 6.9))
        ir = lp(ir, bright); ir[:int(0.012 * SR)] = 0; _IR[key] = ir / np.sqrt(np.sum(ir ** 2))
    tail = fftconvolve(x, _IR[key])[:len(x) + int(size * SR * 0.6)]
    return mix(x * (1 - wet * 0.5), tail * wet)
def chorus(x, depth=0.003, rate=0.8, mixv=0.5):
    n = len(x); i = np.arange(n); d = (0.012 + depth * np.sin(2 * np.pi * rate * i / SR)) * SR
    y = np.interp(i - d, i, x, left=0); return x * (1 - mixv * 0.5) + y * mixv
def tape(x, drive=1.6, wow=0.0025, rate=0.7, cutoff=7000):
    n = len(x); i = np.arange(n)
    idx = i + wow * SR * np.sin(2 * np.pi * rate * i / SR) / (2 * np.pi * rate) * 2 * np.pi * rate * 0.15
    y = np.interp(idx, i, x); y = np.tanh(drive * y) / np.tanh(drive)
    return lp(y, cutoff)
def crackle(n, density=6, level=0.05):
    o = lp(rng.standard_normal(n) * 0.004, 3500)
    for _ in range(int(density * n / SR)):
        p = rng.integers(0, n - 200); o[p:p + 60] += rng.standard_normal(60) * level * rng.random() * np.exp(-np.arange(60) / 10)
    return hp(o, 400)
def finish(x, lufs_rms=0.16, peak=0.89, fade=0.02):
    x = np.asarray(x, dtype=float); x -= np.mean(x)
    nz = np.abs(x) > 1e-4
    if nz.any():   # trim silence at the start (keep 2 ms), tail below -60 dB
        s = max(0, np.argmax(nz) - int(0.002 * SR)); e = len(x) - np.argmax(nz[::-1]); x = x[s:e]
    rms = np.sqrt(np.mean(x[: int(SR * 0.6)] ** 2)) + 1e-9
    x = x * (lufs_rms / rms); pk = np.max(np.abs(x))
    if pk > peak: x = np.tanh(x / pk * 1.2) / np.tanh(1.2) * peak
    f = int(fade * SR)
    if len(x) > 2 * f: x[-f:] *= np.linspace(1, 0, f)
    x[:16] *= np.linspace(0, 1, 16)
    return x

# ---------------- instruments ----------------
def harmonics(f, dur, weights, detune_cents=0.0, vib=(0, 0, 0), phase_rand=True):
    """Additive oscillator. weights(k, t) -> amplitude array for harmonic k (1-based)."""
    t = t_(dur); n = len(t)
    vr, vd, vdelay = vib
    vibr = 1 + vd * np.sin(2 * np.pi * vr * t) * np.clip((t - vdelay) / 0.3, 0, 1) if vd else 1
    f0 = f * 2 ** (detune_cents / 1200)
    ph = 2 * np.pi * np.cumsum(f0 * vibr) / SR
    out = np.zeros(n); k = 1
    while f0 * k < min(12000, SR / 2 - 500):
        out += weights(k, t) * np.sin(k * ph + (rng.random() * 6.28 if phase_rand else 0)); k += 1
    return out

def rhodes(f, dur, vel=1.0):
    t = t_(dur); n = len(t)
    I = (2.2 * vel) * np.exp(-t / 0.35) + 0.25
    x = np.sin(2 * np.pi * f * t + I * np.sin(2 * np.pi * f * t))
    tine = 0.25 * vel * np.sin(2 * np.pi * f * 7.1 * t) * np.exp(-t / 0.03)
    a = np.exp(-t / (1.8 if f < 300 else 1.1))
    trem = 1 - 0.12 * (0.5 + 0.5 * np.sin(2 * np.pi * 4.6 * t))
    return (x * a + tine) * trem * env(n, 0.002, r=0.08)

def piano(f, dur, vel=1.0):
    t = t_(dur); n = len(t); B = 0.00035; o = np.zeros(n)
    for k in range(1, 18):
        fk = f * k * np.sqrt(1 + B * k * k)
        if fk > 11000: break
        amp = (1 / k ** 1.1) * (0.6 + 0.4 * vel)
        tau1, tau2 = 0.25 / (1 + 0.15 * k), (2.6 if f < 260 else 1.6) / (1 + 0.25 * k)
        o += amp * np.sin(2 * np.pi * fk * t + rng.random() * 6) * (0.55 * np.exp(-t / tau1) + 0.45 * np.exp(-t / tau2))
    hammer = lp(rng.standard_normal(n) * np.exp(-t / 0.006), 3000) * 0.15 * vel
    return (o + hammer) * env(n, 0.001, r=0.12)

def saw_voice(f, dur, bright, cents=0.0, vib=(5.2, 0.004, 0.25)):
    return harmonics(f, dur, lambda k, t: (1 / k) * np.exp(-k / np.maximum(bright(t), 0.5)), cents, vib)

def strings(f, dur, attack=0.25):
    n = int(dur * SR)
    o = sum(saw_voice(f, dur, lambda t: 9 + 3 * np.sin(t * 2), c) for c in (-9, -3, 4, 10))
    return lp(o, 4200) * env(n, attack, r=0.35)

def brass(f, dur, fall=False):
    n = int(dur * SR)
    br = lambda t: 2 + 16 * np.clip(t / 0.05, 0, 1) * np.exp(-np.maximum(t - 0.05, 0) / 0.35) + 4
    o = sum(saw_voice(f, dur, br, c, (5.5, 0.003, 0.2)) for c in (-6, 0, 7))
    o *= env(n, 0.018, r=0.06)
    if fall:   # pitch fall at the end, like a section "doit/fall"
        t = t_(dur); idx = np.arange(n) * (1 + 0.5 * np.clip((t - dur * 0.45) / (dur * 0.55), 0, 1) ** 2 * -0.45)
        o = np.interp(np.cumsum(np.gradient(idx)), np.arange(n), o)
    return o

VOWEL = {'a': [(800, 80, 1), (1150, 90, .5), (2900, 120, .25), (3900, 130, .12)],
         'o': [(450, 70, 1), (800, 80, .45), (2830, 100, .1), (3800, 120, .06)],
         'u': [(325, 50, 1), (700, 60, .25), (2700, 170, .05), (3800, 180, .03)],
         'e': [(400, 60, 1), (1600, 80, .35), (2700, 120, .3), (3300, 120, .15)],
         'i': [(270, 50, 1), (2140, 90, .3), (2950, 100, .25), (3900, 120, .12)]}
def voice(f, dur, vowel='a', breath=0.04, vib=(5.4, 0.007, 0.35), glide=0.0):
    form = VOWEL[vowel]; n = int(dur * SR)
    def w(k, t):
        fk = f * k; g = sum(a / (1 + ((fk - F) / B) ** 2) for F, B, a in form)
        return g * (1 / k ** 0.6)
    o = harmonics(f, dur, w, 0, vib) + 0.6 * harmonics(f, dur, w, 7, vib)
    o += bp(rng.standard_normal(n), 900, 4000) * breath
    return o * env(n, 0.06, r=0.25)

def ks(f, dur, damp=0.996, bright=0.5, pick=0.12):
    """Karplus-Strong plucked string."""
    n = int(dur * SR); N = max(2, int(round(SR / f + 0.5))); buf = rng.uniform(-1, 1, N)   # averaging with the next sample shortens the loop by half a sample
    buf = lp(lp(buf, min(f * (3 + 6 * bright) + 400, 9000)), min(f * (3 + 6 * bright) + 400, 9000))   # warmer pluck: excitation scaled to the note
    buf -= np.roll(buf, int(N * pick)) * 0.5   # pluck position comb
    buf += 0.6 * np.sin(2 * np.pi * np.arange(N) / N)   # body: reinforce the fundamental
    out = np.zeros(n)
    for i in range(n):
        j = i % N; out[i] = buf[j]; buf[j] = damp * 0.5 * (buf[j] + buf[(j + 1) % N])
    return out * env(n, 0.001, r=0.05)

def organ(f, dur, bars=(8, 8, 6, 0, 0, 3, 0, 0, 2)):
    ratios = (0.5, 1.5, 1, 2, 3, 4, 5, 6, 8); n = int(dur * SR); t = t_(dur); o = np.zeros(n)
    for r, b in zip(ratios, bars):
        if b and f * r < 11000: o += (b / 8) * np.sin(2 * np.pi * f * r * t + rng.random() * 6)
    click = hp(rng.standard_normal(n) * np.exp(-t / 0.004), 1500) * 0.15
    les = 1 + 0.18 * np.sin(2 * np.pi * 6.3 * t)
    return np.tanh(1.3 * (o * les)) * env(n, 0.006, r=0.06) + click

def sub808(f, dur):
    t = t_(dur); fr = f * (1 + 0.6 * np.exp(-t / 0.03))
    x = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t / 0.9)
    return np.tanh(2.2 * x) * env(len(t), 0.002, r=0.05)

def chord(fn, notes, dur, spread=0.0, **kw):
    return mix(*[at(fn(hz(nn), dur - i * spread, **kw), i * spread) for i, nn in enumerate(notes)])

# ---------------- kits ----------------
def kit_rhodes():
    k = []
    for name, notes in [('Cm9', [m('C', 3), m('G', 3), m('Bb', 3), m('D', 4), m('Eb', 4)]), ('Fm9', [m('F', 2), m('Ab', 3), m('C', 4), m('Eb', 4), m('G', 4)]),
                        ('Abmaj7', [m('Ab', 2), m('G', 3), m('C', 4), m('Eb', 4)]), ('Bb13', [m('Bb', 2), m('Ab', 3), m('D', 4), m('G', 4)]),
                        ('Ebmaj9', [m('Eb', 3), m('G', 3), m('Bb', 3), m('D', 4), m('F', 4)]), ('G7#9', [m('G', 2), m('F', 3), m('B', 3), m('Bb', 4)])]:
        x = chord(rhodes, notes, 2.4, 0.012, vel=0.85); k.append((f'{name} chord', reverb(chorus(tape(x * 0.25, 1.4)), 1.4, 0.22)))
    stab = chord(rhodes, [m('C', 4), m('Eb', 4), m('G', 4), m('Bb', 4)], 0.55, 0, vel=1.0)
    k.append(('Cm7 stab', reverb(tape(stab * 0.3, 1.8), 1.0, 0.15)))
    lick = mix(*[at(rhodes(hz(nn), 0.5, 0.9), i * 0.13) for i, nn in enumerate([m('G', 4), m('Bb', 4), m('C', 5), m('Eb', 5), m('D', 5)])])
    k.append(('Run up', reverb(chorus(tape(lick * 0.3)), 1.2, 0.2)))
    return [(n, x + crackle(len(x), 4, 0.03)) for n, x in k]

def kit_strings():
    k = []
    for name, notes, att, d in [('Am swell', [m('A', 2), m('E', 3), m('A', 3), m('C', 4), m('E', 4)], 0.6, 2.6), ('Fmaj7 swell', [m('F', 2), m('C', 3), m('A', 3), m('E', 4)], 0.6, 2.6),
                                ('Dm9 pad', [m('D', 3), m('A', 3), m('C', 4), m('F', 4), m('E', 4)], 0.4, 2.4), ('E7 tension', [m('E', 2), m('Ab', 3), m('D', 4), m('B', 3)], 0.35, 2.2)]:
        k.append((name, reverb(chord(strings, notes, d, 0, attack=att), 2.4, 0.35)))
    for name, notes in [('Am stab', [m('A', 3), m('C', 4), m('E', 4), m('A', 4)]), ('G stab', [m('G', 3), m('B', 3), m('D', 4), m('G', 4)])]:
        k.append((name, reverb(chord(strings, notes, 0.5, 0, attack=0.02), 1.8, 0.3)))
    k.append(('High line', reverb(mix(*[at(strings(hz(nn), 0.6, 0.06), i * 0.3) for i, nn in enumerate([m('E', 5), m('C', 5), m('B', 4), m('A', 4)])]), 2.2, 0.35)))
    k.append(('Cello note A', reverb(strings(hz(m('A', 2)), 2.0, 0.15), 2.0, 0.3)))
    return k

def kit_horns():
    k = []
    for name, notes, d, fall in [('F stab', [m('F', 3), m('A', 3), m('C', 4), m('F', 4)], 0.42, False), ('Bb stab', [m('Bb', 3), m('D', 4), m('F', 4), m('Bb', 4)], 0.42, False),
                                 ('C7 stab', [m('C', 4), m('E', 4), m('G', 4), m('Bb', 4)], 0.42, False), ('Dm stab', [m('D', 4), m('F', 4), m('A', 4)], 0.42, False),
                                 ('F long', [m('F', 3), m('A', 3), m('C', 4), m('F', 4)], 1.3, False), ('Fall off', [m('C', 4), m('F', 4), m('A', 4)], 1.1, True)]:
        k.append((name, reverb(chord(brass, notes, d, 0, fall=fall), 1.3, 0.2)))
    riff = mix(*[at(brass(hz(nn), dd), s) for nn, s, dd in [(m('F', 4), 0, .18), (m('A', 4), .2, .18), (m('C', 5), .4, .18), (m('D', 5), .6, .3), (m('C', 5), .95, .45)]])
    k.append(('Riff', reverb(riff, 1.2, 0.2)))
    k.append(('Swell to stab', reverb(mix(chord(brass, [m('F', 3), m('C', 4), m('A', 4)], 0.9, 0) * np.concatenate([np.linspace(0.05, 1, int(0.8 * SR)), np.ones(int(0.1 * SR))])[:int(0.9 * SR)]), 1.3, 0.2)))
    return k

def kit_vocals():
    k = []
    for name, f, v, d, gl in [('Ah D', hz(m('D', 4)), 'a', 1.6, 0), ('Oh F', hz(m('F', 4)), 'o', 1.6, 0), ('Ooh A', hz(m('A', 4)), 'u', 1.8, 0),
                              ('Eh C', hz(m('C', 5)), 'e', 1.2, 0), ('Ah low A', hz(m('A', 3)), 'a', 1.8, 0), ('Ee high D', hz(m('D', 5)), 'i', 1.0, 0)]:
        k.append((name, reverb(chorus(voice(f, d, v), 0.002, 0.6, 0.35), 2.0, 0.3)))
    stack = mix(voice(hz(m('D', 4)), 2.2, 'a'), voice(hz(m('F', 4)), 2.2, 'a') * 0.8, voice(hz(m('A', 4)), 2.2, 'a') * 0.7)
    k.append(('Dm choir', reverb(chorus(stack), 2.6, 0.38)))
    chop = mix(*[at(voice(hz(nn), 0.22, vv, vib=(5, 0.0, 0.5)), i * 0.18) for i, (nn, vv) in enumerate([(m('A', 4), 'a'), (m('F', 4), 'o'), (m('D', 4), 'u'), (m('F', 4), 'a')])])
    k.append(('Chopped phrase', reverb(chop, 1.4, 0.25)))
    return k

def kit_lofipiano():
    k = []
    for name, notes in [('Ebmaj9', [m('Eb', 3), m('Bb', 3), m('D', 4), m('F', 4), m('G', 4)]), ('Cm11', [m('C', 3), m('Bb', 3), m('Eb', 4), m('F', 4), m('G', 4)]),
                        ('Abmaj7#11', [m('Ab', 2), m('G', 3), m('C', 4), m('D', 4)]), ('Bb7sus', [m('Bb', 2), m('Ab', 3), m('Eb', 4), m('F', 4)]),
                        ('Gm7', [m('G', 2), m('F', 3), m('Bb', 3), m('D', 4)]), ('Fm9', [m('F', 2), m('Eb', 3), m('Ab', 3), m('C', 4), m('G', 4)])]:
        x = chord(piano, notes, 2.4, 0.018, vel=0.7); x = tape(x * 0.35, 1.5, 0.004, 0.55, 5200); k.append((name, reverb(x, 1.6, 0.25)))
    arp = mix(*[at(piano(hz(nn), 0.8, 0.6), i * 0.16) for i, nn in enumerate([m('Eb', 4), m('G', 4), m('Bb', 4), m('D', 5), m('Bb', 4)])])
    k.append(('Arp', reverb(tape(arp * 0.35, 1.5, 0.004, 0.55, 5200), 1.6, 0.25)))
    k.append(('Single note G', reverb(tape(piano(hz(m('G', 4)), 1.8, 0.8) * 0.4, 1.4, 0.004, 0.55, 5200), 1.6, 0.25)))
    return [(n, x + crackle(len(x), 7, 0.05)) for n, x in k]

def kit_guitar():
    k = []
    shapes = [('Em7 strum', [m('E', 2), m('B', 2), m('D', 3), m('G', 3), m('B', 3), m('E', 4)]), ('Cmaj7 strum', [m('C', 3), m('E', 3), m('G', 3), m('B', 3), m('E', 4)]),
              ('Am9 strum', [m('A', 2), m('E', 3), m('G', 3), m('B', 3), m('C', 4)]), ('D6/9 strum', [m('D', 3), m('A', 3), m('B', 3), m('E', 4), m('F#', 4)])]
    for name, notes in shapes:
        x = mix(*[at(ks(hz(nn), 2.2 - i * 0.02, 0.9965, 0.45), i * 0.022) for i, nn in enumerate(notes)])
        k.append((name, reverb(chorus(x * 0.35, 0.002, 0.5, 0.3), 1.4, 0.2)))
    lick = mix(*[at(ks(hz(nn), 0.6, 0.995, 0.6), s) for nn, s in [(m('B', 3), 0), (m('D', 4), .16), (m('E', 4), .32), (m('G', 4), .48), (m('E', 4), .7)]])
    k.append(('Lick', reverb(lick * 0.4, 1.3, 0.2)))
    k.append(('Muted chank', reverb(mix(*[at(ks(hz(nn), 0.16, 0.97, 0.7), i * 0.008) for i, nn in enumerate([m('E', 3), m('B', 3), m('D', 4), m('G', 4)])]) * 0.6, 0.8, 0.1)))
    k.append(('Harmonic E', reverb(ks(hz(m('E', 5)), 2.0, 0.9985, 0.25, 0.5) * 0.6, 1.8, 0.3)))
    k.append(('Bass pluck E', ks(hz(m('E', 2)), 1.4, 0.997, 0.3) * 0.8))
    return k

def kit_bass():
    k = []
    for nn, nm in [(m('C', 2), 'C'), (m('Eb', 2), 'Eb'), (m('F', 2), 'F'), (m('G', 1), 'G')]:
        k.append((f'808 {nm}', sub808(hz(nn), 1.6)))
    for nn, nm in [(m('C', 2), 'C'), (m('G', 1), 'G')]:
        f = hz(nn); n = int(0.7 * SR)
        x = harmonics(f, 0.7, lambda kk, t: (1 / kk) * np.exp(-kk / (1.5 + 10 * np.exp(-t / 0.08))), 0, (0, 0, 0)) + 0.6 * np.sin(2 * np.pi * f / 2 * t_(0.7))
        k.append((f'Synth bass {nm}', np.tanh(1.5 * x) * env(n, 0.003, r=0.08)))
    lead = mix(*[saw_voice(hz(m('C', 5)), 0.5, lambda t: 6 + 10 * np.exp(-t / 0.1), c, (6, 0.006, 0.1)) for c in (-8, 8)])
    k.append(('Lead stab C', reverb(lead * env(len(lead), 0.004, r=0.1), 1.2, 0.25)))
    pad_ = mix(*[strings(hz(nn), 2.4, 0.5) for nn in (m('C', 3), m('Eb', 3), m('G', 3), m('Bb', 3))])
    k.append(('Dark pad Cm7', reverb(lp(pad_, 1800), 2.4, 0.35)))
    return k

def kit_fx():
    k = []; n = int(2.0 * SR); t = t_(2.0)
    sweep = 300 * (30 ** (t / 2.0)); x = np.zeros(n)
    for i in range(0, n, 2048):
        seg = rng.standard_normal(min(2048, n - i)); x[i:i + len(seg)] = bp(seg, sweep[i] * 0.8, sweep[i] * 1.25 + 50)
    k.append(('Riser', reverb(x * np.linspace(0.1, 1, n) ** 2 + 0.2 * np.sin(2 * np.pi * np.cumsum(110 * 4 ** (t / 2)) / SR) * np.linspace(0, 1, n), 1.5, 0.3)))
    k.append(('Downlifter', reverb((x * np.linspace(0.1, 1, n) ** 2)[::-1], 1.5, 0.3)))
    cym = hp(rng.standard_normal(n), 5000) * np.exp(-t / 0.5); k.append(('Reverse cymbal', reverb(cym, 1.2, 0.3)[::-1]))
    boom = np.sin(2 * np.pi * np.cumsum(40 + 80 * np.exp(-t / 0.05)) / SR) * np.exp(-t / 0.7) + lp(rng.standard_normal(n), 2500) * np.exp(-t / 0.15) * 0.5
    k.append(('Impact', reverb(np.tanh(1.5 * boom), 2.5, 0.4)))
    src = chord(rhodes, [m('C', 3), m('G', 3), m('Eb', 4)], 2.2, 0)
    rate = np.clip(1 - (t_(len(src) / SR) / 1.2) ** 1.6, 0.02, 1); idx = np.cumsum(rate); idx = idx[idx < len(src) - 1]
    k.append(('Tape stop', np.interp(idx, np.arange(len(src)), src)))
    k.append(('Vinyl crackle', crackle(n, 14, 0.12) + lp(rng.standard_normal(n), 900) * 0.01))
    st = bp(rng.standard_normal(n), 800, 3500) * (0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)) * np.exp(-t / 1.5)
    k.append(('Radio static', st + 0.1 * np.sin(2 * np.pi * (600 + 400 * np.sin(2 * np.pi * 1.5 * t)) * t) * np.exp(-t / 1.0)))
    base = chord(rhodes, [m('C', 4), m('Eb', 4), m('G', 4)], 1.0, 0); pos = 0.25 * SR + 0.12 * SR * np.sin(2 * np.pi * 2.6 * t_(0.8))
    k.append(('Scratch', hp(np.interp(pos, np.arange(len(base)), base), 300) * env(len(pos), 0.01, r=0.05)))
    return k

def kit_organ():
    k = []
    for name, notes in [('G chord', [m('G', 2), m('D', 3), m('G', 3), m('B', 3), m('D', 4)]), ('C/G', [m('G', 2), m('C', 3), m('E', 3), m('G', 3), m('C', 4)]),
                        ('Em7', [m('E', 2), m('B', 2), m('D', 3), m('G', 3), m('B', 3)]), ('D7', [m('D', 3), m('F#', 3), m('A', 3), m('C', 4)]),
                        ('Am9', [m('A', 2), m('G', 3), m('B', 3), m('C', 4), m('E', 4)])]:
        k.append((name, reverb(chord(organ, notes, 2.0, 0), 1.8, 0.25)))
    k.append(('Stab G', reverb(chord(organ, [m('G', 3), m('B', 3), m('D', 4), m('G', 4)], 0.35, 0, bars=(8, 8, 8, 8, 0, 0, 0, 0, 4)), 1.2, 0.2)))
    gl = np.zeros(int(1.2 * SR))
    for i, nn in enumerate(range(m('C', 4), m('C', 5) + 1, 2)): gl = mix(gl, at(organ(hz(nn), 0.12), i * 0.06))
    k.append(('Gliss', reverb(gl, 1.6, 0.25)))
    k.append(('Swell D', reverb(organ(hz(m('D', 4)), 2.0) * np.linspace(0, 1, int(2.0 * SR)) ** 1.5, 1.8, 0.3)))
    return k

def kit_orchestra():
    k = []; t = t_(1.6); n = len(t)
    hit = mix(chord(brass, [m('C', 3), m('G', 3), m('C', 4), m('E', 4), m('G', 4)], 0.6, 0), chord(strings, [m('C', 3), m('C', 4), m('G', 4), m('C', 5)], 0.6, 0, attack=0.01))
    hit = mix(hit, np.sin(2 * np.pi * 65 * t_(0.6)) * np.exp(-t_(0.6) / 0.2) * 2, lp(rng.standard_normal(int(0.6 * SR)), 3000) * np.exp(-t_(0.6) / 0.04))
    k.append(('Orch hit C', reverb(hit, 2.6, 0.45)))
    hit2 = mix(chord(brass, [m('Ab', 2), m('Eb', 3), m('Ab', 3), m('C', 4)], 0.6, 0), chord(strings, [m('Ab', 2), m('Ab', 3), m('Eb', 4)], 0.6, 0, attack=0.01))
    k.append(('Orch hit Ab', reverb(hit2, 2.6, 0.45)))
    def timp(f, d=1.6):
        tt = t_(d); return sum(a * np.sin(2 * np.pi * f * r * tt) * np.exp(-tt / (0.9 / r)) for r, a in ((1, 1), (1.5, .5), (1.98, .35), (2.44, .2))) + lp(rng.standard_normal(len(tt)), 600) * np.exp(-tt / 0.03)
    k.append(('Timpani C', reverb(timp(65.4), 2.2, 0.35)))
    roll = mix(*[at(timp(65.4, 0.3) * (0.3 + 0.7 * i / 20), i * 0.06) for i in range(20)])
    k.append(('Timpani roll', reverb(roll, 2.2, 0.35)))
    pz = mix(*[at(ks(hz(nn), 0.5, 0.985, 0.4), i * 0.25) for i, nn in enumerate([m('C', 4), m('G', 4), m('Eb', 4), m('C', 5)])])
    k.append(('Pizzicato', reverb(pz, 1.8, 0.35)))
    harp = mix(*[at(ks(hz(nn), 1.4, 0.998, 0.35), i * 0.045) for i, nn in enumerate([m('C', 4), m('D', 4), m('Eb', 4), m('G', 4), m('Ab', 4), m('C', 5), m('D', 5), m('Eb', 5), m('G', 5), m('C', 6)])])
    k.append(('Harp gliss', reverb(harp, 2.4, 0.4)))
    k.append(('Choir Cm', reverb(chorus(mix(voice(hz(m('C', 4)), 2.4, 'o'), voice(hz(m('Eb', 4)), 2.4, 'o'), voice(hz(m('G', 4)), 2.4, 'o'), voice(hz(m('C', 3)), 2.4, 'o'))), 2.8, 0.4)))
    k.append(('Brass swell', reverb(chord(brass, [m('C', 3), m('G', 3), m('Eb', 4)], 1.6, 0) * np.linspace(0.1, 1, int(1.6 * SR)) ** 2, 2.2, 0.35)))
    return k

KITS = [
    ('cs-rhodes', 'Dusty Rhodes', 'C minor', 'Electric piano chords, a stab and a run, with tape and vinyl', ['keys', 'soul', 'lo-fi'], kit_rhodes),
    ('cs-strings', 'Soul Strings', 'A minor', 'String section swells, stabs and a high line', ['strings', 'soul', 'cinematic'], kit_strings),
    ('cs-horns', 'Horn Section', 'F major', 'Brass stabs, a riff, a fall-off and a swell', ['horns', 'funk', 'boom bap'], kit_horns),
    ('cs-vocals', 'Vocal Chops', 'D minor', '"Ah", "oh", "ooh" vocal chops and a choir stack, no words', ['vocals', 'chops', 'r&b'], kit_vocals),
    ('cs-lofipiano', 'Lo-fi Piano', 'Eb major', 'Jazzy piano chords through warped tape, with crackle', ['keys', 'lo-fi', 'jazz'], kit_lofipiano),
    ('cs-guitar', 'Clean Guitar', 'E minor', 'Strummed chords, a lick, a muted chank and a harmonic', ['guitar', 'r&b', 'soul'], kit_guitar),
    ('cs-bass', 'Bass & Synth', 'C minor', '808 notes, synth bass, a lead stab and a dark pad', ['808', 'bass', 'trap'], kit_bass),
    ('cs-fx', 'FX & Textures', 'Any key', 'Riser, downlifter, reverse cymbal, impact, tape stop, crackle, static, scratch', ['fx', 'transitions'], kit_fx),
    ('cs-organ', 'Gospel Organ', 'G major', 'Drawbar organ chords, a stab, a gliss and a swell', ['organ', 'gospel', 'soul'], kit_organ),
    ('cs-orchestra', 'Orchestra Hits', 'C minor', 'Orchestra hits, timpani, pizzicato, harp, choir and a brass swell', ['orchestral', 'cinematic', 'drill'], kit_orchestra),
]

def write_flac(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp: name = tmp.name
    with wave.open(name, 'w') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', name, '-compression_level', '8', path], check=True); os.unlink(name)

def main():
    os.makedirs(OUT, exist_ok=True); manifest = []
    for kid, name, key, blurb, tags, fn in KITS:
        d = os.path.join(OUT, kid); os.makedirs(d, exist_ok=True); chops = []
        for i, (cname, x) in enumerate(fn()[:8]):
            x = finish(x); f = f'{i + 1:02d}.flac'; write_flac(os.path.join(d, f), x)
            chops.append({'file': f, 'name': cname, 'd': round(len(x) / SR, 2)})
        manifest.append({'id': kid, 'name': name, 'key': key, 'blurb': blurb, 'tags': tags, 'chops': chops})
        print(f'{kid}: {len(chops)} chops, {sum(c["d"] for c in chops):.1f} s')
    with open(os.path.join(OUT, 'kits.json'), 'w') as fh:
        json.dump({'version': 1, 'license': 'Royalty-free. Made from scratch for The Chop Shop; use them in anything you release.', 'kits': manifest}, fh, indent=1)

if __name__ == '__main__':
    main()
