ALTER TABLE `users` ADD COLUMN `role` text DEFAULT 'user' NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_create_order` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_edit_order` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_delete_order` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_cancel_order` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_create_client` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_edit_client` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_delete_client` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_create_vehicle` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_edit_vehicle` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_delete_vehicle` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `users` ADD COLUMN `perm_edit_settings` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `users` SET `role` = 'admin' WHERE lower(trim(`name`)) IN ('kerginaldo', 'davi', 'kerginaldo fernandes', 'davi fernandes', 'davi fernandes da silva') OR lower(trim(`name`)) LIKE 'kerginaldo %' OR lower(trim(`name`)) LIKE 'davi %';
