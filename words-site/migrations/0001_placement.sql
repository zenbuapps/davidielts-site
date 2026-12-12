CREATE TABLE `placement_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`version` text NOT NULL,
	`answers` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`completed_at` text
);

CREATE INDEX `placement_user_created` ON `placement_runs` (`user_id`,`created_at`);