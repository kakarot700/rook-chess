-- App-level theme choice (Paper, Snow, Midnight, Forest, Slate, Obsidian or
-- "system") is saved with the other player settings.
ALTER TABLE player_settings ADD COLUMN app_theme TEXT NOT NULL DEFAULT 'system';
