"""Prepares the songs that take turns in the game (see src/assets/LICENSES.md). Requires numpy, librosa, pyloudnorm and ffmpeg.
python3 tools/music.py FOLDER   (with the originals and the chosen layers)
Each loop carries 0.1 s of its end in front and 0.3 s of its start behind: that way the jump is not heard even if the mp3 adds silence."""
import subprocess, sys
import librosa
import numpy as np
import pyloudnorm

SRC, R = sys.argv[1], 44100
def read(name):
    x = librosa.load(f'{SRC}/{name}', sr=R, mono=False)[0]
    return x if x.ndim == 2 else np.stack([x, x])
def mp3(name, x, ch=2, rate=None):
    x = x if ch == 2 else x.mean(0, keepdims=True)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(R), '-ac', str(ch), '-i', '-', '-b:a', rate or ('96k' if ch == 2 else '64k'), f'src/assets/music/{name}.mp3'], input=np.clip(x, -.97, .97).T.astype(np.float32).tobytes(), check=True)
# All equally loud to the ear (LUFS); the peaks are rounded off a little.
THEME, FINALE = -18, -16.7
def level(x, lufs, of=None): return np.tanh(x * 10 ** ((lufs - pyloudnorm.Meter(R).integrated_loudness((x if of is None else of).T)) / 20) * 1.05) / 1.05
def around(x): return np.concatenate([x[:, -int(.1 * R):], x, x[:, :int(.3 * R)]], 1)
def loop(src, name, start, length, blend):
    x = read(src); a, n, c = int(start * R), int(length * R), int(blend * R); k = np.linspace(0, np.pi / 2, c); y = x[:, a:a + n].copy()
    y[:, -c:] = y[:, -c:] * np.cos(k) + x[:, a - c:a] * np.sin(k)
    y = level(y, THEME); mp3(name, around(y)); print(name, 'loop 0.1 to', round(.1 + n / R, 3), 'peak', round(abs(y).max(), 2))
def cut(src, name, tail=.5):
    y = level(read(src), FINALE); m = int(tail * R); y[:, -m:] *= np.linspace(1, 0, m); mp3(name, y); print(name, round(y.shape[1] / R, 2), 's')

loop('incompetech_laidback.mp3', 'cover-2', 29.861, 64.993, .3)
loop('incompetech_sardana.mp3', 'trail-1', 41.912, 60.325, .5)
loop('chase-buleria.wav', 'buleria', 8.522, 30.023, .05)
x = read('fs175200.mp3'); m = int(R); x[:, -m:] *= np.linspace(1, 0, m); x = level(x, THEME); mp3('trail-2', around(np.pad(x, ((0, 0), (0, int(8 * R)))))); print('trail-2 loop 0.1 to', round(.1 + x.shape[1] / R + 8, 3))
# The three N2 takes and "La era al caer la tarde" are used whole. The ending fades over `fade` seconds and during the last `blend` the beginning comes in again.
def whole(src, name, fade, blend):
    x = level(read(src), THEME); q, c = int(.02 * R), int(blend * R); x[:, :q] *= np.linspace(0, 1, q); f = int(fade * R); head = x[:, :c + int(.3 * R)].copy()
    x[:, -f:] *= np.cos(np.linspace(0, np.pi / 2, f)) ** 1.5; y = x; y[:, -c:] += head[:, :c] * np.sin(np.linspace(0, np.pi / 2, c)) ** 1.5
    mp3(name, np.concatenate([np.zeros((2, int(.1 * R))), y, head[:, c:]], 1), rate='128k'); print(name, 'loop', round(.1 + blend, 3), 'to', round(.1 + y.shape[1] / R, 3))
for k, n in ((4, 3), (2, 4), (1, 5)): whole(f'n2-take{k}.wav', f'cover-{n}', 10, 6)
whole('era.wav', 'cover-6', 10, 6)
# "Scrubland": three layers of the same length, levelled together. The balance of the approved mix is left untouched.
base = read('bendir.wav') + read('guitar.wav') * .9; low = read('low.wav'); cajon = read('cajon.wav') + read('claps.wav'); full = base + low + cajon
for name, x, ch in (('scrubland-base', base, 2), ('scrubland-low', low, 1), ('scrubland-cajon', cajon, 2)): mp3(name, around(level(x, THEME, full)), ch)
print('scrubland loop 0.1 to', round(.1 + full.shape[1] / R, 3))
cut('fs447805.mp3', 'win-2'); cut('fs44367.mp3', 'lose-1'); cut('lose-guitar.mp3', 'lose-2')
