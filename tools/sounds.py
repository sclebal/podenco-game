"""Prepares the first songs and the recorded effects (see src/assets/LICENSES.md). Requires numpy, librosa and ffmpeg.
python3 tools/sounds.py FOLDER   (with the Freesound mp3s: 847641, 450206, 118965, 521587 and 878238)
The loops repeat a little of the beginning at the end: that way the jump is not heard even if the mp3 adds silence."""
import subprocess, sys, wave
import librosa
import numpy as np

SRC, OUT = sys.argv[1], 'src/assets/'

def read(id, rate, mono=True):
    x = librosa.load(f'{SRC}/{id}.mp3', sr=rate, mono=mono)[0]
    return x if mono or x.ndim == 2 else np.stack([x, x])
def wav(path, x, rate):
    x = np.atleast_2d(x); o = wave.open(path, 'wb'); o.setnchannels(len(x)); o.setsampwidth(2); o.setframerate(rate)
    o.writeframes((np.clip(x.T, -1, 1) * 32767).astype(np.int16).tobytes()); o.close()
def mp3(name, x, rate=44100):
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(rate), '-ac', '2', '-i', '-', '-b:a', '96k', f'{OUT}{name}.mp3'], input=x.T.astype(np.float32).tobytes(), check=True)
def level(x, rms): return np.tanh(x * rms / np.sqrt(np.mean(x ** 2)) * 1.05) / 1.05

def loop(id, name, first, start, length, blend):
    """From `first`; on reaching start+length it jumps to `start`."""
    r = 44100; x = read(id, r, False); a, n, c = int(start * r), int(length * r), int(blend * r)
    k = np.linspace(0, np.pi / 2, c); y = x[:, int(first * r):a + n].copy()
    y[:, -c:] = y[:, -c:] * np.cos(k) + x[:, a - c:a] * np.sin(k)
    y = level(np.concatenate([y, x[:, a:a + int(.3 * r)]], 1), .1); m = int(.05 * r)
    if first < start: y[:, :m] *= np.linspace(0, 1, m)
    mp3(name, y); print(name, 'loop', round(start - first, 3), round(start - first + length, 3), 'peak', round(abs(y).max(), 2))

loop('847641', 'music/cover-1', 5, 15.42, 52.24, 1.2)
x = read('450206', 44100, False)[:, int(.13 * 44100):]; m = int(.9 * 44100); x[:, -m:] *= np.linspace(1, 0, m); mp3('music/win-1', level(x, .12))

# Sniffing, without the treble that sticks it to the ear (without the first and third, which have a click): the background noise between sniffs is subtracted, and each one is saved separately, in 0.2 s slots.
R = 32000; x = read('118965', R); S = librosa.stft(x, n_fft=1024, hop_length=128); A = np.abs(S)
part = A[:, int(.35 * R / 128):int(2.4 * R / 128)]; noise = np.percentile(part, 30, axis=1, keepdims=True); f = librosa.fft_frequencies(sr=R, n_fft=1024)[:, None]
gain = np.clip(1 - 1.6 * (noise / (A + 1e-9)) ** 1.2, 0, 1)
gain = np.apply_along_axis(lambda v: np.convolve(v, np.ones(5) / 5, 'same'), 1, np.apply_along_axis(lambda v: np.convolve(v, np.ones(7) / 7, 'same'), 0, gain))
y = librosa.istft(S * gain * f ** 4 / (f ** 4 + 350 ** 4) / (1 + (f / 2200) ** 4) ** .5, hop_length=128, length=len(x)); out = []; was = []
for c in [.63, 1.05, 1.26, 1.46, 1.67, 1.87, 2.08, 2.29]:
    s = y[int((c - .075) * R):int((c + .085) * R)] * np.hanning(int(.16 * R) + 2)[1:-1][:int((c + .085) * R) - int((c - .075) * R)]
    was.append((np.sqrt(np.mean(s ** 2)), np.sqrt(np.mean(y[int((c + .085) * R):int((c + .12) * R)] ** 2))))
    out.append(np.pad(s * .12 / np.sqrt(np.mean(s ** 2)), (0, int(.2 * R) - len(s))))
print('sniffing: sniff versus gap, dB', [int(20 * np.log10(a / (b + 1e-9))) for a, b in was]); wav(OUT + 'sniffing.wav', np.tanh(np.concatenate(out)), R)

# Boots: six separate steps in 0.4 s slots, also without treble.
x = read('521587', R); X = np.fft.rfft(x); q = np.arange(len(X)) * R / len(x); x = np.fft.irfft(X / (1 + (q / 1800) ** 4) ** .5, len(x)); e = np.abs(x) > .02; i = 0; out = []
while i < len(x) and len(out) < 6:
    if not e[i]: i += 1; continue
    s = x[max(0, i - 160):][:int(.36 * R)].copy(); s = np.pad(s, (0, int(.4 * R) - len(s))); s[int(.3 * R):int(.36 * R)] *= np.linspace(1, 0, int(.36 * R) - int(.3 * R)); s[int(.36 * R):] = 0
    out.append(s * .5 / np.abs(s).max()); i += int(.5 * R)
print('boots', len(out)); wav(OUT + 'boots.wav', np.concatenate(out), R)
x = read('878238', R); x[-800:] *= np.linspace(1, 0, 800); wav(OUT + 'tap.wav', x, R)
