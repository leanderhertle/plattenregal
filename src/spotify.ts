import type { Playlist, Track } from "./library";
import { BasePlayer, type PlayerState } from "./player";

const API = "https://api.spotify.com/v1";
const MAX_TRACKS = 2000;

/** Fehler mit einem Satz, den man direkt anzeigen kann. */
export class SpotifyError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

type Json = Record<string, any>;

export class SpotifyApi {
  private token = "";
  private expires = 0;
  private pending: Promise<void> | null = null;

  constructor(private readonly fetchToken: () => Promise<{ token: string; expires_in: number }>) {}

  private async refresh() {
    this.pending ??= this.fetchToken()
      .then((t) => {
        this.token = t.token;
        this.expires = Date.now() + (t.expires_in - 60) * 1000;
      })
      .finally(() => (this.pending = null));
    await this.pending;
  }

  async call(method: string, path: string, body?: Json, attempt = 0): Promise<Json | null> {
    if (Date.now() >= this.expires) await this.refresh();
    let r: Response;
    try {
      r = await fetch(path.startsWith("https:") ? path : API + path, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new SpotifyError("Spotify ist gerade nicht erreichbar.");
    }
    if (r.status === 401 && attempt === 0) {
      this.expires = 0;
      return this.call(method, path, body, 1);
    }
    if (r.status === 429 && attempt < 3) {
      const wait = Number(r.headers.get("Retry-After")) || 2 ** attempt * 2;
      if (wait > 60) throw new SpotifyError("Spotify bremst gerade alle Anfragen. Versuch es später noch einmal.", 429);
      await new Promise((ok) => setTimeout(ok, wait * 1000));
      return this.call(method, path, body, attempt + 1);
    }
    const text = await r.text();
    if (!r.ok) {
      const reason = text.includes("PREMIUM_REQUIRED") ? "Dafür braucht es Spotify Premium." : `Spotify antwortet mit Fehler ${r.status}.`;
      throw new SpotifyError(reason, r.status);
    }
    // Manche Player-Aufrufe antworten leer oder mit Text, der kein JSON ist.
    try { return text ? JSON.parse(text) : null; } catch { return null; }
  }
}

const image = (images: Json[] | undefined, width: number): string | undefined =>
  [...(images ?? [])].sort((a, b) => (a.width ?? 999) - (b.width ?? 999)).find((i) => (i.width ?? 999) >= width)?.url ?? images?.[0]?.url;

const artists = (x: Json) => (x.artists ?? []).map((a: Json) => a.name).join(", ");

export function toTrack(t: Json | null | undefined): Track | null {
  if (!t?.id || t.is_local) return null;
  const images = t.album?.images ?? t.images ?? t.show?.images;
  return {
    id: t.id,
    uri: t.uri,
    title: t.name,
    artist: artists(t) || t.show?.name || "",
    duration: (t.duration_ms ?? 0) / 1000,
    albumId: t.album?.id ?? t.id,
    cover: image(images, 300),
    coverSmall: image(images, 60),
    coverLarge: image(images, 640),
  };
}

function toAlbum(a: Json): Track {
  return {
    id: `album:${a.id}`, uri: a.uri, title: a.name, artist: artists(a), duration: 0, albumId: a.id, isAlbum: true,
    cover: image(a.images, 300), coverSmall: image(a.images, 60), coverLarge: image(a.images, 640),
  };
}

/** Lädt Seite für Seite, damit die ersten Platten sofort im Regal stehen. */
const paged = (api: SpotifyApi, path: string, map: (x: Json) => Track | null) =>
  async (onMore: (tracks: Track[]) => void) => {
    const seen = new Set<string>();
    const all: Track[] = [];
    let next: string | null = path;
    while (next && all.length < MAX_TRACKS) {
      const page: Json | null = await api.call("GET", next);
      for (const x of page?.items ?? []) {
        const t = x && map(x);
        if (t && !seen.has(t.id)) seen.add(t.id), all.push(t);
      }
      onMore([...all]);
      next = page?.next ?? null;
    }
  };

export async function loadLibrary(api: SpotifyApi): Promise<Playlist[]> {
  const shelves: Playlist[] = [
    { id: "lieblinge", name: "Lieblingssongs", tracks: [], load: paged(api, "/me/tracks?limit=50", (x) => toTrack(x.track)) },
    { id: "zuletzt", name: "Zuletzt gehört", tracks: [], load: paged(api, "/me/player/recently-played?limit=50", (x) => toTrack(x.track)) },
    { id: "alben", name: "Meine Alben", tracks: [], load: paged(api, "/me/albums?limit=50", (x) => (x.album ? toAlbum(x.album) : null)) },
  ];
  let next: string | null = "/me/playlists?limit=50";
  while (next) {
    const page: Json | null = await api.call("GET", next);
    for (const p of page?.items ?? []) {
      if (!p?.id) continue;
      shelves.push({
        id: p.id, name: p.name, tracks: [], contextUri: p.uri,
        load: paged(api, `/playlists/${p.id}/items?limit=50`, (x) => toTrack(x.item ?? x.track)),
      });
    }
    next = page?.next ?? null;
  }
  return shelves;
}

export async function searchSpotify(api: SpotifyApi, query: string): Promise<Track[]> {
  const q = encodeURIComponent(query);
  // Seit Februar 2026 liefert die Suche höchstens zehn Treffer je Anfrage.
  const pages = await Promise.all([0, 10, 20].map((o) => api.call("GET", `/search?type=track,album&limit=10&offset=${o}&q=${q}`)));
  const tracks = pages.flatMap((p) => p?.tracks?.items ?? []).map(toTrack);
  const albums = (pages[0]?.albums?.items ?? []).slice(0, 6).map(toAlbum);
  const seen = new Set<string>();
  return [...tracks, ...albums].filter((t): t is Track => !!t && !seen.has(t.id) && !!seen.add(t.id));
}

/**
 * Fernbedienung für die normale Spotify-App. Der Ton kommt von dort. Alle paar
 * Sekunden wird nachgeschaut, was läuft, also zählt auch, was du dort startest.
 */
export class SpotifyPlayer extends BasePlayer {
  library: Playlist[] = [];
  private deviceId: string | null = null;
  private timer = 0;
  private polling = false;
  /** Bis dahin zählen Antworten nicht, die noch den Stand vor unserem Befehl zeigen. */
  private hold = 0;
  private expected = "";
  private volumeTimer = 0;

  constructor(private api: SpotifyApi, private openApp: () => Promise<unknown>, private notice: (text: string) => void) {
    super();
    document.addEventListener("visibilitychange", () => !document.hidden && this.schedule(100));
    this.schedule(0);
  }

  stop() {
    clearTimeout(this.timer);
    this.schedule = () => {};
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.poll(), ms);
  }

  private async poll() {
    if (this.polling) return;
    this.polling = true;
    const asked = performance.now();
    let wait = 6000;
    try {
      const s = await this.api.call("GET", "/me/player");
      this.apply(s, asked);
      const { track, playing } = this.state;
      if (track && playing) wait = Math.max(500, Math.min(4000, (track.duration - this.position()) * 1000 + 500));
    } catch (e) {
      if ((e as Error).message === "abgemeldet") return this.stop();
      wait = 15000;
    } finally {
      this.polling = false;
    }
    this.schedule(document.hidden ? Math.max(wait, 15000) : wait);
  }

  private apply(s: Json | null, asked: number) {
    if (!s) return performance.now() > this.hold && this.state.playing ? this.emit({ playing: false }) : undefined;
    const track = toTrack(s.item);
    if (asked < this.hold && track?.id !== this.expected) return;
    this.deviceId = s.device?.id ?? null;
    this.setClock((s.progress_ms ?? 0) / 1000 + (s.is_playing ? (performance.now() - asked) / 2000 : 0));
    const known = this.library.find((p) => p.contextUri && p.contextUri === s.context?.uri)?.id;
    const change: Partial<PlayerState> = {
      playing: !!s.is_playing,
      shuffle: !!s.shuffle_state,
      volume: s.device?.volume_percent != null && !this.volumeTimer ? s.device.volume_percent / 100 : this.state.volume,
      device: s.device?.name ?? "",
    };
    if (track) Object.assign(change, { track, shelfId: known ?? this.state.shelfId });
    if (track && track.id !== this.state.track?.id) void this.checkLiked(track);
    if ((Object.keys(change) as (keyof PlayerState)[]).some((k) => k === "track" ? change.track?.id !== this.state.track?.id : change[k] !== this.state[k])) this.emit(change);
  }

  private async checkLiked(track: Track) {
    try {
      const r = await this.api.call("GET", `/me/library/contains?uris=${encodeURIComponent(track.uri!)}`);
      if (this.state.track?.id === track.id) this.emit({ liked: !!(r as unknown as boolean[])?.[0] });
    } catch { /* Herz bleibt leer */ }
  }

  /** Sucht ein Gerät. Läuft Spotify nicht, wird es gestartet. */
  private async device(): Promise<string> {
    if (this.deviceId) return this.deviceId;
    for (let i = 0; i < 12; i++) {
      const list: Json[] = (await this.api.call("GET", "/me/player/devices"))?.devices ?? [];
      const usable = list.filter((d) => d.id && !d.is_restricted);
      const d = usable.find((x) => x.is_active) ?? usable.find((x) => x.type === "Computer") ?? (i > 2 ? usable[0] : undefined);
      if (d) return (this.deviceId = d.id);
      if (i === 0) {
        this.notice("Spotify wird gestartet …");
        await this.openApp().catch(() => {});
      }
      await new Promise((ok) => setTimeout(ok, 1500));
    }
    throw new SpotifyError("Ich finde kein Gerät. Öffne kurz die Spotify-App.");
  }

  /** Führt einen Befehl aus. Ist das gemerkte Gerät weg, wird einmal neu gesucht. */
  private async command(method: string, path: string, body?: Json) {
    try {
      for (let i = 0; ; i++) {
        const id = await this.device();
        try {
          await this.api.call(method, `${path}${path.includes("?") ? "&" : "?"}device_id=${id}`, body);
          break;
        } catch (e) {
          if ((e as SpotifyError).status !== 404 || i) throw e;
          this.deviceId = null;
        }
      }
    } catch (e) {
      this.hold = 0;
      this.notice((e as Error).message);
    }
    this.schedule(700);
  }

  play(shelf: Playlist, index: number) {
    const t = shelf.tracks[index];
    if (!t?.uri) return;
    this.hold = performance.now() + 4000;
    this.expected = t.id;
    // Ein Album startet mit seinem ersten Song. Welcher das ist, meldet Spotify gleich.
    if (t.isAlbum) this.hold = 0;
    else {
      this.setClock(0);
      this.emit({ track: t, shelfId: shelf.id, playing: true, liked: shelf.id === "lieblinge" });
      void this.checkLiked(t);
    }
    if (t.isAlbum) this.state.shelfId = shelf.id;
    const body = t.isAlbum ? { context_uri: t.uri }
      : shelf.contextUri ? { context_uri: shelf.contextUri, offset: { uri: t.uri } }
      : { uris: shelf.tracks.slice(index).filter((x) => !x.isAlbum && x.uri).slice(0, 100).map((x) => x.uri) };
    void this.command("PUT", "/me/player/play", { ...body, position_ms: 0 });
  }

  toggle() {
    if (!this.state.track) return;
    const playing = !this.state.playing;
    this.setClock(this.position());
    this.hold = performance.now() + 1200;
    this.expected = "";
    this.emit({ playing });
    void this.command("PUT", playing ? "/me/player/play" : "/me/player/pause");
  }

  next() { void this.command("POST", "/me/player/next"); }

  previous() {
    if (this.position() > 3) this.seek(0);
    else void this.command("POST", "/me/player/previous");
  }

  seek(seconds: number) {
    this.setClock(seconds);
    this.hold = performance.now() + 1200;
    this.expected = "";
    this.emit({});
    void this.command("PUT", `/me/player/seek?position_ms=${Math.round(seconds * 1000)}`);
  }

  setShuffle(on: boolean) {
    this.hold = performance.now() + 1200;
    this.expected = "";
    this.emit({ shuffle: on });
    void this.command("PUT", `/me/player/shuffle?state=${on}`);
  }

  setVolume(volume: number) {
    this.emit({ volume });
    clearTimeout(this.volumeTimer);
    this.volumeTimer = window.setTimeout(() => {
      this.volumeTimer = 0;
      void this.command("PUT", `/me/player/volume?volume_percent=${Math.round(volume * 100)}`);
    }, 250);
  }

  toggleLike() {
    const { track, liked } = this.state;
    if (!track?.uri) return;
    this.emit({ liked: !liked });
    this.api.call(liked ? "DELETE" : "PUT", `/me/library?uris=${encodeURIComponent(track.uri)}`).catch((e) => {
      this.emit({ liked });
      this.notice(e.message);
    });
  }
}
