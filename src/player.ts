import type { Playlist, Track } from "./library";

export interface PlayerState {
  track: Track | null;
  /** Aus welcher Reihe der Song stammt, falls bekannt. */
  shelfId: string | null;
  playing: boolean;
  shuffle: boolean;
  liked: boolean;
  /** 0 bis 1 */
  volume: number;
  /** Name des Geräts, aus dem der Ton kommt */
  device: string;
}

/**
 * Alles, was der 3D-Raum von einer Musikquelle braucht. Der Raum reagiert nur auf
 * `onChange`. Deshalb legt er auch Songs auf, die in der normalen Spotify-App starten.
 */
export interface Player {
  readonly state: PlayerState;
  /** Aktuelle Position in Sekunden */
  position(): number;
  play(shelf: Playlist, index: number): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  setShuffle(on: boolean): void;
  setVolume(volume: number): void;
  toggleLike(): void;
  onChange(listener: (state: PlayerState) => void): void;
}

/** Uhr und Zustand, die beide Player gemeinsam haben. */
export abstract class BasePlayer implements Player {
  state: PlayerState = { track: null, shelfId: null, playing: false, shuffle: false, liked: false, volume: 0.6, device: "" };
  private base = 0;
  private since = 0;
  private listeners: ((s: PlayerState) => void)[] = [];

  position() {
    const { track, playing } = this.state;
    if (!track) return 0;
    return Math.min(this.base + (playing ? (performance.now() - this.since) / 1000 : 0), track.duration || Infinity);
  }

  protected setClock(seconds: number) {
    this.base = seconds;
    this.since = performance.now();
  }

  onChange(listener: (s: PlayerState) => void) {
    this.listeners.push(listener);
  }

  protected emit(change: Partial<PlayerState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l(this.state);
  }

  abstract play(shelf: Playlist, index: number): void;
  abstract toggle(): void;
  abstract next(): void;
  abstract previous(): void;
  abstract seek(seconds: number): void;
  abstract setShuffle(on: boolean): void;
  abstract setVolume(volume: number): void;
  abstract toggleLike(): void;
}

/** Spielt nichts ab, sondern zählt nur die Zeit. Zum Ausprobieren ohne Spotify. */
export class DemoPlayer extends BasePlayer {
  private shelf: Playlist | null = null;
  private index = 0;
  private history: number[] = [];
  private likes = new Set<string>();

  constructor() {
    super();
    setInterval(() => {
      const { track, playing } = this.state;
      if (track && playing && this.position() >= track.duration) this.next();
    }, 500);
  }

  play(shelf: Playlist, index: number) {
    this.shelf = shelf;
    this.history = [];
    this.start(index);
  }

  toggle() {
    if (!this.state.track) return;
    this.setClock(this.position());
    this.emit({ playing: !this.state.playing });
  }

  next() {
    const n = this.shelf?.tracks.length ?? 0;
    if (!n) return;
    this.history.push(this.index);
    const step = this.state.shuffle && n > 1 ? 1 + Math.floor(Math.random() * (n - 1)) : 1;
    this.start((this.index + step) % n);
  }

  previous() {
    const n = this.shelf?.tracks.length ?? 0;
    if (!n) return;
    if (this.position() > 3) return this.seek(0);
    this.start(this.history.pop() ?? (this.index - 1 + n) % n);
  }

  seek(seconds: number) {
    this.setClock(seconds);
    this.emit({});
  }

  setShuffle(shuffle: boolean) { this.emit({ shuffle }); }
  setVolume(volume: number) { this.emit({ volume }); }

  toggleLike() {
    const id = this.state.track?.id;
    if (!id) return;
    if (!this.likes.delete(id)) this.likes.add(id);
    this.emit({ liked: this.likes.has(id) });
  }

  private start(index: number) {
    this.index = index;
    this.setClock(0);
    const track = this.shelf!.tracks[index];
    this.emit({ track, shelfId: this.shelf!.id, playing: true, liked: this.likes.has(track.id) });
  }
}
