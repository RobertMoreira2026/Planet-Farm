// Planet Farm — dados do jogo (Fase 1 · MVP).
// Compartilhado entre a interface e a cena 3D. O servidor valida tudo de
// novo com os mesmos números (server/src/actions.ts).

export interface CropDef {
  id: string;
  name: string;
  emoji: string;
  seedCost: number;
  growSeconds: number;
  sellPrice: number;
  xp: number;
  unlockLevel: number;
  /** Cor principal da planta madura na cena 3D. */
  color: number;
  /** Cor secundária (folhas / detalhes). */
  leafColor: number;
}

export const CROPS: CropDef[] = [
  { id: "trigo", name: "Trigo", emoji: "🌾", seedCost: 10, growSeconds: 30, sellPrice: 18, xp: 6, unlockLevel: 1, color: 0xe8b93c, leafColor: 0x7fae4c },
  { id: "milho", name: "Milho", emoji: "🌽", seedCost: 16, growSeconds: 60, sellPrice: 30, xp: 10, unlockLevel: 1, color: 0xf2c230, leafColor: 0x4e9b3a },
  { id: "cenoura", name: "Cenoura", emoji: "🥕", seedCost: 14, growSeconds: 45, sellPrice: 26, xp: 9, unlockLevel: 2, color: 0xef7d1a, leafColor: 0x57a83e },
  { id: "tomate", name: "Tomate", emoji: "🍅", seedCost: 24, growSeconds: 90, sellPrice: 46, xp: 15, unlockLevel: 3, color: 0xe5484d, leafColor: 0x3f8f35 },
  { id: "morango", name: "Morango", emoji: "🍓", seedCost: 30, growSeconds: 120, sellPrice: 58, xp: 19, unlockLevel: 4, color: 0xd92c3a, leafColor: 0x3f8f35 },
  { id: "abobora", name: "Abóbora", emoji: "🎃", seedCost: 40, growSeconds: 180, sellPrice: 80, xp: 26, unlockLevel: 5, color: 0xf07f13, leafColor: 0x4e8f35 },
];

export function cropById(id: string): CropDef | undefined {
  return CROPS.find((c) => c.id === id);
}

/** XP total acumulado necessário para estar no nível dado (nível 1 = 0). */
export function xpForLevel(level: number): number {
  let total = 0;
  for (let l = 1; l < level; l++) total += 40 + (l - 1) * 30;
  return total;
}

export function levelFromXp(xp: number): number {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return level;
}

/** Progresso 0..1 dentro do nível atual, para a barra de XP. */
export function xpProgress(xp: number): { level: number; into: number; needed: number } {
  const level = levelFromXp(xp);
  const base = xpForLevel(level);
  const needed = xpForLevel(level + 1) - base;
  return { level, into: xp - base, needed };
}

export const MAX_PLOTS = 24;
export const START_PLOTS = 6;
/** Cada expansão libera +3 canteiros. */
export const EXPANSION_STEP = 3;

export function expansionCost(unlockedPlots: number): number | null {
  if (unlockedPlots >= MAX_PLOTS) return null;
  const step = Math.round((unlockedPlots - START_PLOTS) / EXPANSION_STEP);
  return 150 + step * 150;
}

/** Regar reduz o tempo restante de crescimento em 40%. */
export const WATER_TIME_CUT = 0.4;

/** Capacidade do balde de água (enchido no poço). */
export const MAX_WATER = 5;

export interface PlotState {
  cropId: string;
  plantedAtMs: number;
  watered: boolean;
}

export interface SaveState {
  coins: number;
  xp: number;
  level: number;
  unlockedPlots: number;
  water: number;
  maxWater: number;
  plots: (PlotState | null)[];
}

/** Progresso de crescimento 0..1 de um canteiro no instante `nowMs`. */
export function growthOf(plot: PlotState, nowMs: number): number {
  const crop = cropById(plot.cropId);
  if (!crop) return 1;
  const totalMs = crop.growSeconds * 1000 * (plot.watered ? 1 - WATER_TIME_CUT : 1);
  return Math.min(1, Math.max(0, (nowMs - plot.plantedAtMs) / totalMs));
}

/**
 * Estágio visual de crescimento (4 estágios bem distintos):
 * 0 = broto · 1 = mudinha · 2 = crescendo (quase lá) · 3 = madura.
 */
export function growthStage(growth: number): 0 | 1 | 2 | 3 {
  if (growth >= 1) return 3;
  if (growth >= 0.66) return 2;
  if (growth >= 0.33) return 1;
  return 0;
}

export const STAGE_NAMES = ["broto", "mudinha", "crescendo", "madura"] as const;
