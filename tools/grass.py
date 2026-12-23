"""Prepares the passes through grass for the rabbit (see src/assets/LICENSES.md).
python3 tools/grass.py recording.wav src/assets/grass.wav
Six whole passes, each at the start of a 1.1 s slot (`SLOT` in src/soundscape.ts)."""
import sys, wave
import numpy as np

SLOT, RATE = 1.1, 32000
w = wave.open(sys.argv[1]); sr = w.getframerate()
b = np.frombuffer(w.readframes(w.getnframes()), np.uint8).reshape(-1, 3).astype(np.int32)  # 24 bits, one channel
x = ((b[:, 0] | b[:, 1] << 8 | b[:, 2] << 16) << 8 >> 8) / 8388608
out = []
for a in [1.80, 3.70, 7.00, 8.55, 10.10, 11.50]:
    s = x[int(a * sr):int((a + SLOT - .05) * sr)]
    n = len(s); m = int(round(n * RATE / sr)); F = np.fft.rfft(s)[:m // 2 + 1]; f = np.arange(len(F)) * sr / n
    F = F * f ** 2 / (f ** 2 + 220 ** 2) / np.sqrt(1 + (f / 6500) ** 2)  # no rumble; the highest hiss, tamed
    y = np.fft.irfft(F, m) * m / n
    k = int(.03 * RATE); y[:k] *= np.linspace(0, 1, k); y[-2 * k:] *= np.linspace(1, 0, 2 * k)
    y *= .115 / np.sqrt(np.sort(y ** 2)[-int(.4 * RATE):].mean())
    out.append(np.pad(np.tanh(y), (0, int(SLOT * RATE) - m)))  # stray peaks are rounded off
o = wave.open(sys.argv[2], 'wb'); o.setnchannels(1); o.setsampwidth(2); o.setframerate(RATE)
o.writeframes((np.concatenate(out) * 32767).astype(np.int16).tobytes()); o.close()
