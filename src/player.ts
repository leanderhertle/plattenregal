import type { Track } from "./library";

export interface PlayerState {
  track: Track | null;
  /** Aus welcher Reihe der Song stammt, falls bekannt. */
  shelfId: string | null;
  playing: boolean;
  shuffle: boolean;
}

/**
 * Alles, was der 3D-Raum von einer Musikquelle braucht. Der Raum reagiert nur auf
 * `onChange`. Eine Spotify-Anbindung kann deshalb auch Songs melden, die in der
 * normalen Spotify-App gestartet wurden, und die Platte wird trotzdem aufgelegt.
 */
export interface Player {
  readonly state: PlayerState;
  /** Aktuelle Position in Sekunden */
  position(): number;
  play(queue: Track[], index: number, shelfId: string): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  setShuffle(on: boolean): void;
  onChange(listener: (state: PlayerState) => void): void;
}

/** Spielt nichts ab, sondern zählt nur die Zeit. Zum Ausprobieren ohne Spotify. */
export class DemoPlayer implements Player {
  state: PlayerState = { track: null, shelfId: null, playing: false, shuffle: false };
  private queue: Track[] = [];
  private index = 0;
  private history: number[] = [];
  private base = 0;
  private since = 0;
  private listeners: ((s: PlayerState) => void)[] = [];

  constructor() {
    setInterval(() => {
      const { track, playing } = this.state;
      if (track && playing && this.position() >= track.duration) this.next();
    }, 500);
  }

  position() {
    const { track, playing } = this.state;
    if (!track) return 0;
    const t = this.base + (playing ? (performance.now() - this.since) / 1000 : 0);
    return Math.min(t, track.duration);
  }

  play(queue: Track[], index: number, shelfId: string) {
    this.queue = queue;
    this.history = [];
    this.start(index, shelfId);
  }

  toggle() {
    if (!this.state.track) return;
    this.base = this.position();
    this.since = performance.now();
    this.emit({ playing: !this.state.playing });
  }

  next() {
    const n = this.queue.length;
    if (!n) return;
    this.history.push(this.index);
    const step = this.state.shuffle && n > 1 ? 1 + Math.floor(Math.random() * (n - 1)) : 1;
    this.start((this.index + step) % n);
  }

  previous() {
    const n = this.queue.length;
    if (!n) return;
    if (this.position() > 3) return this.seek(0);
    this.start(this.history.pop() ?? (this.index - 1 + n) % n);
  }

  seek(seconds: number) {
    this.base = seconds;
    this.since = performance.now();
    this.emit({});
  }

  setShuffle(on: boolean) {
    this.emit({ shuffle: on });
  }

  onChange(listener: (s: PlayerState) => void) {
    this.listeners.push(listener);
  }

  private start(index: number, shelfId = this.state.shelfId) {
    this.index = index;
    this.base = 0;
    this.since = performance.now();
    this.emit({ track: this.queue[index], shelfId, playing: true });
  }

  private emit(change: Partial<PlayerState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l(this.state);
  }
}
