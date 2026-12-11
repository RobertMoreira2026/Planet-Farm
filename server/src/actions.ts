// Ações do Planet Farm (Fase 1 · MVP).
//
// Todo o progresso do jogador vive numa única linha de `game_save`.
// Cada ação valida a jogada no servidor (moedas, nível, tempo de
// crescimento) antes de gravar — o cliente nunca é a fonte da verdade.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

// --- Dados do jogo (espelho validado de client/src/gameData.ts) ---

interface CropDef {
  seedCost: number;
  growSeconds: number;
  sellPrice: number;
  xp: number;
  unlockLevel: number;
}

const CROPS: Record<string, CropDef> = {
  trigo: { seedCost: 10, growSeconds: 30, sellPrice: 18, xp: 6, unlockLevel: 1 },
  milho: { seedCost: 16, growSeconds: 60, sellPrice: 30, xp: 10, unlockLevel: 1 },
  cenoura: { seedCost: 14, growSeconds: 45, sellPrice: 26, xp: 9, unlockLevel: 2 },
  tomate: { seedCost: 24, growSeconds: 90, sellPrice: 46, xp: 15, unlockLevel: 3 },
  morango: { seedCost: 30, growSeconds: 120, sellPrice: 58, xp: 19, unlockLevel: 4 },
  abobora: { seedCost: 40, growSeconds: 180, sellPrice: 80, xp: 26, unlockLevel: 5 },
};

const MAX_PLOTS = 24;
const START_PLOTS = 6;
const START_COINS = 120;
const EXPANSION_STEP = 3;
const WATER_TIME_CUT = 0.4;
/** Balde de água: enche no poço, cada regada gasta 1 unidade. */
const MAX_WATER = 5;
const START_WATER = 3;

function xpForLevel(level: number): number {
  let total = 0;
  for (let l = 1; l < level; l++) total += 40 + (l - 1) * 30;
  return total;
}

function levelFromXp(xp: number): number {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return level;
}

function expansionCost(unlockedPlots: number): number | null {
  if (unlockedPlots >= MAX_PLOTS) return null;
  const step = Math.round((unlockedPlots - START_PLOTS) / EXPANSION_STEP);
  return 150 + step * 150;
}

// --- Estado salvo ---

interface PlotState {
  cropId: string;
  plantedAtMs: number;
  watered: boolean;
}

type SaveRow = typeof schema.gameSave.$inferSelect;

function parsePlots(raw: string): (PlotState | null)[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.map((p) => {
      if (
        p !== null &&
        typeof p === "object" &&
        typeof (p as PlotState).cropId === "string" &&
        typeof (p as PlotState).plantedAtMs === "number" &&
        typeof (p as PlotState).watered === "boolean" &&
        CROPS[(p as PlotState).cropId]
      ) {
        return p as PlotState;
      }
      return null;
    });
  } catch {
    return [];
  }
}

interface GameState {
  coins: number;
  xp: number;
  unlockedPlots: number;
  water: number;
  plots: (PlotState | null)[];
}

function normalize(row: SaveRow): GameState {
  const unlockedPlots = Math.min(MAX_PLOTS, Math.max(START_PLOTS, row.unlockedPlots));
  const plots = parsePlots(row.plots).slice(0, unlockedPlots);
  while (plots.length < unlockedPlots) plots.push(null);
  const water = Math.min(MAX_WATER, Math.max(0, row.water ?? START_WATER));
  return { coins: row.coins, xp: row.xp, unlockedPlots, water, plots };
}

async function loadSave(ctx: Ctx): Promise<SaveRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.gameSave).limit(1);
  const existing = rows[0];
  if (existing) return existing;
  const [created] = await db
    .insert(schema.gameSave)
    .values({
      coins: START_COINS,
      xp: 0,
      unlockedPlots: START_PLOTS,
      water: START_WATER,
      plots: JSON.stringify(Array.from({ length: START_PLOTS }, () => null)),
      updatedAt: Date.now(),
    })
    .returning();
  if (!created) throw new Error("Não foi possível criar o progresso do jogador.");
  return created;
}

async function persist(ctx: Ctx, id: number, state: GameState): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.gameSave)
    .set({
      coins: state.coins,
      xp: state.xp,
      unlockedPlots: state.unlockedPlots,
      water: state.water,
      plots: JSON.stringify(state.plots),
      updatedAt: Date.now(),
    })
    .where(eq(schema.gameSave.id, id));
}

const saveResponse = z.object({
  coins: z.number(),
  xp: z.number(),
  level: z.number(),
  unlockedPlots: z.number(),
  water: z.number(),
  maxWater: z.number(),
  plots: z.array(
    z
      .object({
        cropId: z.string(),
        plantedAtMs: z.number(),
        watered: z.boolean(),
      })
      .nullable(),
  ),
});

type SaveResponse = z.infer<typeof saveResponse>;

function toResponse(state: GameState): SaveResponse {
  return {
    coins: state.coins,
    xp: state.xp,
    level: levelFromXp(state.xp),
    unlockedPlots: state.unlockedPlots,
    water: state.water,
    maxWater: MAX_WATER,
    plots: state.plots,
  };
}

function growthOf(plot: PlotState, nowMs: number): number {
  const crop = CROPS[plot.cropId];
  if (!crop) return 1;
  const totalMs = crop.growSeconds * 1000 * (plot.watered ? 1 - WATER_TIME_CUT : 1);
  return Math.min(1, Math.max(0, (nowMs - plot.plantedAtMs) / totalMs));
}

export const Actions = {
  getSave: defineAction({
    description: "Retorna o progresso salvo do jogador no Planet Farm (moedas, XP, nível, canteiros e plantações).",
    request: z.object({}),
    response: saveResponse,
    async handler(ctx): Promise<SaveResponse> {
      const row = await loadSave(ctx);
      return toResponse(normalize(row));
    },
  }),

  plant: defineAction({
    description: "Planta uma semente num canteiro vazio, descontando o custo da semente das moedas.",
    request: z.object({
      plotIndex: z.number().int().min(0).max(MAX_PLOTS - 1),
      cropId: z.string().min(1).max(32),
    }),
    response: saveResponse,
    async handler(ctx, args): Promise<SaveResponse> {
      const crop = CROPS[args.cropId];
      if (!crop) throw new Error("Cultura desconhecida.");
      const row = await loadSave(ctx);
      const state = normalize(row);
      if (args.plotIndex >= state.unlockedPlots) throw new Error("Esse canteiro ainda está bloqueado. Expanda o terreno para liberá-lo.");
      if (state.plots[args.plotIndex]) throw new Error("Esse canteiro já está plantado.");
      if (levelFromXp(state.xp) < crop.unlockLevel) throw new Error(`Essa cultura libera no nível ${crop.unlockLevel}.`);
      if (state.coins < crop.seedCost) throw new Error("Moedas insuficientes para essa semente. Colha algo para juntar mais.");
      state.coins -= crop.seedCost;
      state.plots[args.plotIndex] = { cropId: args.cropId, plantedAtMs: Date.now(), watered: false };
      await persist(ctx, row.id, state);
      ctx.invalidateQueries();
      return toResponse(state);
    },
  }),

  water: defineAction({
    description: "Rega um canteiro plantado gastando 1 água do balde, cortando 40% do tempo total de crescimento da cultura.",
    request: z.object({ plotIndex: z.number().int().min(0).max(MAX_PLOTS - 1) }),
    response: saveResponse,
    async handler(ctx, args): Promise<SaveResponse> {
      const row = await loadSave(ctx);
      const state = normalize(row);
      const plot = state.plots[args.plotIndex];
      if (!plot) throw new Error("Não há nada plantado nesse canteiro.");
      if (plot.watered) throw new Error("Esse canteiro já foi regado.");
      if (growthOf(plot, Date.now()) >= 1) throw new Error("Essa planta já está pronta para colher.");
      if (state.water <= 0) throw new Error("Balde vazio! Toque no poço para pegar água.");
      state.water -= 1;
      plot.watered = true;
      await persist(ctx, row.id, state);
      ctx.invalidateQueries();
      return toResponse(state);
    },
  }),

  collectWater: defineAction({
    description: "Enche o balde de água no poço da fazenda, até a capacidade máxima.",
    request: z.object({}),
    response: saveResponse,
    async handler(ctx): Promise<SaveResponse> {
      const row = await loadSave(ctx);
      const state = normalize(row);
      if (state.water >= MAX_WATER) throw new Error("O balde já está cheio de água.");
      state.water = MAX_WATER;
      await persist(ctx, row.id, state);
      ctx.invalidateQueries();
      return toResponse(state);
    },
  }),

  harvest: defineAction({
    description: "Colhe um canteiro maduro, creditando o preço de venda em moedas e o XP da cultura.",
    request: z.object({ plotIndex: z.number().int().min(0).max(MAX_PLOTS - 1) }),
    response: saveResponse,
    async handler(ctx, args): Promise<SaveResponse> {
      const row = await loadSave(ctx);
      const state = normalize(row);
      const plot = state.plots[args.plotIndex];
      if (!plot) throw new Error("Não há nada plantado nesse canteiro.");
      const crop = CROPS[plot.cropId];
      if (!crop) throw new Error("Cultura desconhecida.");
      if (growthOf(plot, Date.now()) < 1) throw new Error("Essa planta ainda está crescendo.");
      state.coins += crop.sellPrice;
      state.xp += crop.xp;
      state.plots[args.plotIndex] = null;
      await persist(ctx, row.id, state);
      ctx.invalidateQueries();
      return toResponse(state);
    },
  }),

  expand: defineAction({
    description: "Compra a próxima expansão de terreno (+3 canteiros) com moedas, até o máximo de 24 canteiros.",
    request: z.object({}),
    response: saveResponse,
    async handler(ctx): Promise<SaveResponse> {
      const row = await loadSave(ctx);
      const state = normalize(row);
      const cost = expansionCost(state.unlockedPlots);
      if (cost === null) throw new Error("O terreno já está no tamanho máximo.");
      if (state.coins < cost) throw new Error(`Moedas insuficientes: a expansão custa ${cost}.`);
      state.coins -= cost;
      state.unlockedPlots += EXPANSION_STEP;
      while (state.plots.length < state.unlockedPlots) state.plots.push(null);
      await persist(ctx, row.id, state);
      ctx.invalidateQueries();
      return toResponse(state);
    },
  }),

  resetSave: defineAction({
    description: "Apaga o progresso e recomeça o Planet Farm do zero (moedas e canteiros iniciais).",
    request: z.object({}),
    response: saveResponse,
    async handler(ctx): Promise<SaveResponse> {
      const state: GameState = {
        coins: START_COINS,
        xp: 0,
        unlockedPlots: START_PLOTS,
        water: START_WATER,
        plots: Array.from({ length: START_PLOTS }, () => null) as (PlotState | null)[],
      };
      const row = await loadSave(ctx);
      await persist(ctx, row.id, state);
      ctx.invalidateQueries();
      return toResponse(state);
    },
  }),
} satisfies ActionsModule;
