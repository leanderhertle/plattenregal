/** Nadel und leises Knistern, komplett berechnet. Liegt über der Musik aus Spotify. */
export class Crackle {
  private ctx: AudioContext | null = null;
  private loop: GainNode | null = null;
  private wanted = false;
  enabled = true;
  /** 1 ist normal */
  loudness = 1;

  private open() {
    if (this.ctx) return this.ctx;
    const ctx = (this.ctx = new AudioContext());
    const seconds = 7;
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        low = low * 0.985 + (Math.random() * 2 - 1) * 0.015;
        d[i] = low * 0.12;
      }
      for (let k = 0; k < seconds * 16; k++) {
        const at = Math.floor(Math.random() * (d.length - 200)), loud = Math.random() ** 5 * 0.75 + 0.04;
        for (let i = 0; i < 120; i++) d[at + i] += (Math.random() * 2 - 1) * loud * Math.exp(-i / 14);
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    this.loop = ctx.createGain();
    this.loop.gain.value = 0;
    source.connect(this.loop).connect(ctx.destination);
    source.start();
    return ctx;
  }

  /** Die Nadel setzt auf. */
  drop() {
    if (!this.enabled) return;
    const ctx = this.open();
    void ctx.resume();
    const t = ctx.currentTime;
    const thump = ctx.createOscillator(), g = ctx.createGain();
    thump.frequency.setValueAtTime(95, t);
    thump.frequency.exponentialRampToValueAtTime(38, t + 0.12);
    g.gain.setValueAtTime(0.22 * this.loudness, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    thump.connect(g).connect(ctx.destination);
    thump.start(t);
    thump.stop(t + 0.25);
  }

  run(on: boolean, volume: number) {
    this.wanted = on && this.enabled;
    if (!this.ctx && !this.wanted) return;
    const ctx = this.open();
    if (this.wanted) void ctx.resume();
    this.loop!.gain.setTargetAtTime(this.wanted ? (0.05 + volume * 0.1) * this.loudness : 0, ctx.currentTime, 0.25);
    if (!this.wanted) setTimeout(() => !this.wanted && void ctx.suspend(), 1500);
  }
}
