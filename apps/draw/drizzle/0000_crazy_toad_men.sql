CREATE TABLE `audit` (
	`id` text NOT NULL,
	`rev` integer NOT NULL,
	`event` text NOT NULL,
	PRIMARY KEY(`id`, `rev`)
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`number` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`version` integer NOT NULL,
	`doc` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `version_per_draw` ON `documents` (`id`,`version`);--> statement-breakpoint
CREATE TABLE `registry` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`ref` text NOT NULL,
	`request_id` text NOT NULL,
	`created` text NOT NULL,
	`rev` integer NOT NULL,
	`doc` text NOT NULL,
	`last` text NOT NULL,
	`brief` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `registry_code_unique` ON `registry` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `registry_ref_unique` ON `registry` (`ref`);--> statement-breakpoint
CREATE UNIQUE INDEX `registry_request_id_unique` ON `registry` (`request_id`);--> statement-breakpoint
CREATE TABLE `results` (
	`id` text NOT NULL,
	`part` integer NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`id`, `part`)
);
