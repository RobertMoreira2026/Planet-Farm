DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE game_save (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  coins integer NOT NULL DEFAULT 120,
  xp integer NOT NULL DEFAULT 0,
  unlocked_plots integer NOT NULL DEFAULT 6,
  plots text NOT NULL DEFAULT '[]',
  updated_at integer NOT NULL
);
