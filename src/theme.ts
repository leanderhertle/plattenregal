/** Farben und Material des Raums. Neue Stile einfach hier ergänzen. */
export interface Theme {
  label: string;
  wall: string;
  floor: string;
  wood: { base: string; dark: string; grain: number; roughness: number };
  back: string;
  plate: { bg: string; ink: string };
  deck: string;
  metal: string;
  lamp: string;
  lampPower: number;
  ambient: number;
}

export const THEMES = {
  holz: {
    label: "Holz",
    wall: "#35574f",
    floor: "#4b2f20",
    wood: { base: "#a5673a", dark: "#4a2412", grain: 1, roughness: 0.62 },
    back: "#4a2a19",
    plate: { bg: "#e8d9b8", ink: "#2b1c12" },
    deck: "#7a4526",
    metal: "#d5cbb8",
    lamp: "#ffd2a0",
    lampPower: 1050,
    ambient: 0.34,
  },
  modern: {
    label: "Modern",
    wall: "#c9cdd2",
    floor: "#8e9297",
    wood: { base: "#f1f2f3", dark: "#cfd3d8", grain: 0.15, roughness: 0.4 },
    back: "#b3b8be",
    plate: { bg: "#16181b", ink: "#ffffff" },
    deck: "#1b1d21",
    metal: "#e6e9ee",
    lamp: "#fff3e4",
    lampPower: 850,
    ambient: 0.6,
  },
} satisfies Record<string, Theme>;

export type ThemeName = keyof typeof THEMES;
