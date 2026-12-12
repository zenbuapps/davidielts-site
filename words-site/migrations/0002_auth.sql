-- 帳號、登入驗證碼、登入 session、手動白名單。
-- 學習資料表（students / plans / attempts / cards / readings / placement_runs）的 user_id
-- 一律存 users.id，不再使用 ChatGPT 平台標頭。

CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`role` text DEFAULT 'student' NOT NULL,
	`access_source` text,
	`access_until` text,
	`access_checked_at` text,
	`created_at` text NOT NULL,
	`last_login_at` text
);
CREATE UNIQUE INDEX `users_email` ON `users` (`email`);

CREATE TABLE `login_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`code_hash` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`ip` text,
	`created_at` text NOT NULL
);
CREATE INDEX `login_codes_email` ON `login_codes` (`email`, `created_at`);
CREATE INDEX `login_codes_ip` ON `login_codes` (`ip`, `created_at`);

CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`last_seen_at` text
);
CREATE INDEX `sessions_user` ON `sessions` (`user_id`);

CREATE TABLE `allowlist` (
	`email` text PRIMARY KEY NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`expires_at` text,
	`added_by` text NOT NULL,
	`created_at` text NOT NULL
);

CREATE INDEX `plans_user_lesson` ON `plans` (`user_id`, `lesson`);
CREATE INDEX `attempt_user_created` ON `attempts` (`user_id`, `created_at`);

-- 驗證失敗紀錄（防暴力猜碼）。
CREATE TABLE `auth_failures` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`email` text NOT NULL,
	`ip` text,
	`created_at` text NOT NULL
);
CREATE INDEX `auth_failures_email` ON `auth_failures` (`email`, `created_at`);
CREATE INDEX `auth_failures_ip` ON `auth_failures` (`ip`, `created_at`);
