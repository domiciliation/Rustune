import { useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { idOf, unique } from "./data";
import type { Track } from "./player";
import { discoverQuery, shuffled, spread, today } from "./mixes";
import { useTaste, wanted } from "./taste";

export type Mood = { id: string; name: string; sub: string; colors: [string, string]; genres: string[] };
export const MOODS: Mood[] = [
  { id: "sport", name: "Sport", sub: "Énergie et tempo", colors: ["#ff5a1f", "#c81e0e"], genres: ["trap", "edm", "hip hop", "drum and bass", "hardstyle", "rap", "big room"] },
  { id: "focus", name: "Concentration", sub: "Pour bosser sans distraction", colors: ["#2f8dff", "#0f3fae"], genres: ["lo-fi", "ambient", "classical piano", "study beats", "instrumental", "neoclassical"] },
  { id: "nuit", name: "Nuit", sub: "Calme et feutré", colors: ["#5b3df0", "#1a1060"], genres: ["chillhop", "downtempo", "dark r&b", "trip hop", "alternative r&b", "late night"] },
  { id: "soiree", name: "Soirée", sub: "Pour faire monter l'ambiance", colors: ["#ff4f8b", "#b3125a"], genres: ["dance pop", "house", "reggaeton", "afrobeats", "latin pop", "amapiano", "edm"] },
  { id: "detente", name: "Détente", sub: "Souffler un peu", colors: ["#1fbf8a", "#0a6a55"], genres: ["acoustic", "bossa nova", "soul", "jazz", "chill", "neo soul", "folk"] },
  { id: "route", name: "Route", sub: "Fenêtre ouverte, volume haut", colors: ["#ffb020", "#c8600a"], genres: ["rock", "pop rock", "classic rock", "indie rock", "country", "alternative rock"] },
  { id: "melancolie", name: "Mélancolie", sub: "Quand ça ne va pas fort", colors: ["#6b7a99", "#2b3350"], genres: ["sad", "singer-songwriter", "indie folk", "piano", "sad rap", "emo"] },
  { id: "joie", name: "Bonne humeur", sub: "Ça sourit direct", colors: ["#ffd23f", "#e8590c"], genres: ["pop", "funk", "disco", "reggae", "summer", "dance"] },
];

export function useMood(id: string) {
  const [roll, setRoll] = useState(0);
  const taste = useTaste();
  const mood = MOODS.find((m) => m.id === id);
  const day = today() + "mood" + id + roll;
  const plan = useMemo(() => {
    if (!mood) return [];
    const genres = shuffled(mood.genres, day);
    return Array.from({ length: 12 }, (_, i) => ({ genre: genres[i % genres.length], offset: (Math.floor(shuffled(Array.from({ length: 12 }, (_, k) => k), day + i)[0]) * 10) }));
  }, [id, day]);
  const res = useQueries({ queries: plan.map((p) => discoverQuery(p)) });
  const stamp = res.map((r) => r.dataUpdatedAt).join();
  const loading = res.some((r) => r.isPending);
  const tracks = useMemo(() => {
    const all = unique(res.flatMap((r) => (r.data as Track[] | undefined) ?? [])).filter(wanted);
    const seen = new Map<string, number>();
    const kept = shuffled(all, day + "t").filter((t) => { const k = idOf(t.artists[0] ?? {}) || t.artists[0]?.name || ""; const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return n <= 3; });
    return spread(kept).slice(0, 100);
  }, [stamp, day, taste]);
  return { mood, tracks, loading, reroll: () => setRoll((r) => r + 1) };
}
