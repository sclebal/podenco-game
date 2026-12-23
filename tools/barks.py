"""Trims and cleans the barks from the cocker recording (see src/assets/LICENSES.md).
python3 tools/barks.py recording.wav src/assets/barks.wav listen/original.wav
It only removes: gravel, wind and ball. It adds no treble or attack; the recording has enough of those."""
import sys, wave
import numpy as np

w = wave.open(sys.argv[1]); sr = w.getframerate()
x = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, w.getnchannels()) / 32768
x = x[:, 0]  # a single microphone: adding the two cancels part of the treble
N, H = 1024, 256
win = np.sqrt(np.hanning(N + 1)[:N])

def save(path, y):
    o = wave.open(path, 'wb'); o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr)
    o.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes()); o.close()
def frames(s):
    return np.array([np.fft.rfft(s[i:i + N] * win) for i in range(0, len(s) - N, H)])

# The barks with hardly any other sound, before or after.
STARTS = [1.37, 4.17, 4.69, 5.77, 11.67, 12.79, 13.80, 18.86, 21.80, 28.25]
f = np.fft.rfftfreq(N, 1 / sr)
low = 1 / np.sqrt(1 + (260 / np.maximum(f, 1)) ** 8)  # the bark starts at 600 Hz: below that there is only wind and thumps
out = []
for a in STARTS:
    noise = np.median(np.abs(frames(x[int((a - .13) * sr):int((a - .02) * sr)])) ** 2, axis=0)  # what sounds just before
    s = x[int((a - .04) * sr):int((a + .34) * sr)]
    S = frames(s); P = np.abs(S) ** 2
    gain = np.maximum(1 - 3 * noise / np.maximum(P, 1e-12), .05) ** .5
    y, norm = np.zeros(len(s)), np.zeros(len(s))
    for k, F in enumerate(S * gain * low):
        y[k * H:k * H + N] += np.fft.irfft(F, N) * win; norm[k * H:k * H + N] += win ** 2
    y /= np.maximum(norm, .1)
    env = np.convolve(np.abs(y), np.ones(240) / 240, 'same'); loud = np.flatnonzero(env > env.max() * .1)
    y = y[max(0, loud[0] - int(.004 * sr)):loud[-1] + int(.045 * sr)]
    i, o = int(sr * .002), int(sr * .04)
    y[:i] *= np.linspace(0, 1, i); y[-o:] *= np.cos(np.linspace(0, np.pi / 2, o)) ** 2
    power = np.sqrt(np.sort(y ** 2)[-int(sr * .08):].mean())
    y *= min(.24 / power, .9 / np.abs(y).max())
    out += [y, np.zeros(int(sr * .15))]
save(sys.argv[2], np.concatenate(out))
save(sys.argv[3], x[int(11.4 * sr):int(14.3 * sr)])  # an untouched piece, to compare in /sound.html
