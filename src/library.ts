export interface Track {
  id: string;
  title: string;
  artist: string;
  /** Länge in Sekunden */
  duration: number;
  /** Bild-URLs. Fehlen sie, wird ein Beispielcover gezeichnet. */
  cover?: string;
  coverSmall?: string;
  coverLarge?: string;
  uri?: string;
  /** Songs vom selben Album teilen sich eine Platte. */
  albumId?: string;
  isAlbum?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  contextUri?: string;
  /** Lädt die Songs erst, wenn das Brett zu sehen ist. */
  load?: (onMore: (tracks: Track[]) => void) => Promise<void>;
}

/** Kleiner Zufallsgenerator mit festem Startwert, damit Beispiele stabil bleiben. */
export function seeded(text: string): () => number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Alle Namen sind erfunden.
const ARTISTS = ["Mira Holm", "Die Nachbarn", "Kopfsteinpflaster", "Lune & Otis", "Velvet Tram", "Paul Ostwind", "Hafenlicht", "The Slow Elevators", "Juno Achterbahn", "Kaffee Kollektiv", "Neon Kiosk", "Ada Fjord", "Betonblumen", "Marlo Quist", "Sieben Uhr", "Papiermond", "Tape Garden", "Echo Allee", "Frau Sommer", "Linie 11"];
const TITLES = ["Erste Bahn", "Honig", "Lange Schatten", "Soft Landing", "Balkon", "Ozean im Glas", "Blue Tiles", "Halb so wild", "Mitternachtstoast", "Paper Planes Home", "Karussell", "Low Tide", "Zimmer 14", "Regen auf Blech", "Golden Static", "Umweg", "Second Sun", "Fensterplatz", "Leise Lampen", "Marmelade", "Kassette B", "Hello Harbour", "Tausend Treppen", "Warm Machines", "Sonntag, kurz", "Drift", "Postkarte", "Northern Kitchen", "Wolkenbruch", "Dancing Shoes Off", "Kiesel", "Late Checkout", "Samt", "Übermorgen", "Orange Room", "Schwimmbad", "Tiny Parade", "Altbau", "Moonlit Parking", "Flieder"];

function demo(id: string, name: string, count: number): Playlist {
  const rnd = seeded(id);
  const titles = [...TITLES].sort(() => rnd() - 0.5);
  const tracks = Array.from({ length: count }, (_, i): Track => ({
    id: `${id}-${i}`,
    title: titles[i % titles.length] + (i >= titles.length ? " (live)" : ""),
    artist: ARTISTS[Math.floor(rnd() * ARTISTS.length)],
    duration: 140 + Math.floor(rnd() * 150),
  }));
  return { id, name, tracks };
}

export const DEMO_LIBRARY: Playlist[] = [
  demo("sonntag", "Sonntagmorgen", 46),
  demo("nacht", "Nachtfahrt", 58),
  demo("kueche", "Küche, laut", 34),
  demo("fokus", "Fokus", 120),
];

export function searchTracks(library: Playlist[], query: string): Track[] {
  const words = query.toLocaleLowerCase("de").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return library
    .flatMap((p) => p.tracks)
    .filter((t) => {
      const text = `${t.title} ${t.artist}`.toLocaleLowerCase("de");
      return words.every((w) => text.includes(w));
    });
}
