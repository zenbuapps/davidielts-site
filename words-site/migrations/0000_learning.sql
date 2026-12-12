CREATE TABLE `attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`word_id` text NOT NULL,
	`kind` text NOT NULL,
	`question_key` text NOT NULL,
	`answer` text NOT NULL,
	`correct` integer NOT NULL,
	`created_at` text NOT NULL
);

CREATE INDEX `attempt_user_day` ON `attempts` (`user_id`,`day`);
CREATE TABLE `cards` (
	`user_id` text NOT NULL,
	`word_id` text NOT NULL,
	`known` integer NOT NULL,
	`day` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `word_id`)
);

CREATE TABLE `plans` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`lesson` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `day`)
);

CREATE TABLE `readings` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`source_lesson` integer NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL
);

CREATE INDEX `reading_user_day` ON `readings` (`user_id`,`day`);
CREATE TABLE `students` (
	`user_id` text PRIMARY KEY NOT NULL,
	`nickname` text DEFAULT '' NOT NULL,
	`started_day` text NOT NULL,
	`created_at` text NOT NULL
);
