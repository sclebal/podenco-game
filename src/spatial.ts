import { airCutoff, behind, distance, echoShare, loudness, sideways, type Ear, type Falloff, type Place } from './acoustics';

/** Echo off the hillsides, one for many sounds: each decides how much to send it. */
export function hillside(ctx: BaseAudioContext, out: AudioNode) {
  const input = ctx.createGain(), dull = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1700 });
  input.connect(dull);
  for (const [wait, level, side] of [[0.13, 0.8, -0.7], [0.29, 0.55, 0.7], [0.47, 0.3, -0.2]]) {
    const echo = new DelayNode(ctx, { delayTime: wait, maxDelayTime: 0.5 });
    dull.connect(echo).connect(new GainNode(ctx, { gain: level })).connect(new StereoPannerNode(ctx, { pan: side })).connect(out);
  }
  return input;
}

/**
 * A place in the scrubland: whatever goes in through `input` comes out with the volume, treble, echo and side
 * it should have. It is created once and moved, instead of wiring nodes for every hit.
 * It does not use the browser's 3D panner: its HRTF took between 2 and 10 dB of treble even from nearby
 * sounds, and required moving a separate listener. Here everything comes from the dog's position (`ear`).
 */
export class Spot {
  readonly input: GainNode;
  private air: BiquadFilterNode;
  private level: GainNode;
  private panner: StereoPannerNode;
  private send: GainNode | null = null;

  constructor(ctx: BaseAudioContext, out: AudioNode, echo: AudioNode | null) {
    this.input = ctx.createGain();
    this.air = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0 });
    this.level = ctx.createGain();
    this.panner = ctx.createStereoPanner();
    this.input.connect(this.air).connect(this.level).connect(this.panner).connect(out);
    if (echo) { this.send = new GainNode(ctx, { gain: 0 }); this.input.connect(this.send).connect(echo); }
  }

  /** `ease` 0: at once, for something that starts to play; otherwise it smoothly follows what moves. */
  place(at: Place, ear: Ear, falloff: Falloff, t: number, { ease = 0, volume = 1, echo = 1, hidden = 0 } = {}) {
    const d = distance(ear, at), back = behind(ear, at), far = loudness(d, falloff) * volume;
    const set = (p: AudioParam, v: number) => { if (ease) p.setTargetAtTime(v, t, ease); else p.setValueAtTime(v, t); };
    set(this.panner.pan, sideways(ear, at));
    set(this.air.frequency, airCutoff(d * (falloff.air ?? 1)) * (1 - 0.45 * back) * (1 - 0.65 * hidden));
    set(this.level.gain, far * (1 - 0.15 * back) * (1 - 0.35 * hidden));
    if (this.send) set(this.send.gain, far * echoShare(d) * echo);
  }

  disconnect() { this.input.disconnect(); this.panner.disconnect(); this.send?.disconnect(); }
}
