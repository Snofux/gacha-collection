CREATE TABLE IF NOT EXISTS twitch_auth (twitch_user_id TEXT PRIMARY KEY,twitch_username TEXT NOT NULL,access_token TEXT NOT NULL,refresh_token TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS gacha_redemptions (redemption_id TEXT PRIMARY KEY,twitch_user_id TEXT NOT NULL,twitch_username TEXT NOT NULL,reward_id TEXT NOT NULL,status TEXT NOT NULL,prize_id INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,completed_at TEXT);
CREATE INDEX IF NOT EXISTS redemption_lookup ON gacha_redemptions(twitch_username,created_at);
CREATE TABLE IF NOT EXISTS collections (twitch_user_id TEXT NOT NULL,twitch_username TEXT NOT NULL,reward_id INTEGER NOT NULL CHECK(reward_id BETWEEN 1 AND 10),quantity INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(twitch_user_id,reward_id));
CREATE TABLE IF NOT EXISTS album_requests (id INTEGER PRIMARY KEY AUTOINCREMENT,message_id TEXT NOT NULL UNIQUE,twitch_user_id TEXT NOT NULL,twitch_username TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',started_at INTEGER,completed_at INTEGER);
CREATE INDEX IF NOT EXISTS album_queue ON album_requests(status,id);
CREATE TABLE IF NOT EXISTS album_cooldowns (twitch_user_id TEXT PRIMARY KEY,last_request_at INTEGER NOT NULL);
