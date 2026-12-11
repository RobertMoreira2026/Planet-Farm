// Drizzle schema for Planet Farm.
//
// The whole player progress lives in a single `game_save` row (id = 1):
// coins, XP, how many plots are unlocked, and the plots themselves as a
// JSON array of { cropId, plantedAtMs, watered } | null entries.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const gameSave = sqliteTable("game_save", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  coins: integer("coins").notNull().default(120),
  xp: integer("xp").notNull().default(0),
  unlockedPlots: integer("unlocked_plots").notNull().default(6),
  water: integer("water").notNull().default(3),
  plots: text("plots").notNull().default("[]"),
  updatedAt: integer("updated_at").notNull().default(0),
});
