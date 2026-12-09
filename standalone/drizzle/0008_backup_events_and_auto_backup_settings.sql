CREATE TABLE `backup_events` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `kind` text NOT NULL,
  `origin` text NOT NULL,
  `status` text NOT NULL,
  `file_name` text DEFAULT '' NOT NULL,
  `drive_file_id` text,
  `drive_link` text,
  `detail` text DEFAULT '' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `backup_settings` (
  `id` integer PRIMARY KEY NOT NULL,
  `auto_enabled` integer DEFAULT 0 NOT NULL,
  `frequency` text DEFAULT 'weekly' NOT NULL,
  `updated_at` integer NOT NULL
);
