// Migrations embutidas — GERADO por scripts/generate-migrations.ts.
// Não edite na mão: altere os SQL em drizzle/ e rode
// `bun run generate:migrations` de novo.

export const MIGRATIONS: ReadonlyArray<{ tag: string; sql: string }> = [
  {
    "tag": "0001_initial",
    "sql": "CREATE TABLE entries (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  text TEXT NOT NULL,\n  created_at INTEGER NOT NULL\n);\n"
  },
  {
    "tag": "0002_garage_tables",
    "sql": "DROP TABLE IF EXISTS entries;\n--> statement-breakpoint\nCREATE TABLE clients (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name TEXT NOT NULL,\n  phone TEXT NOT NULL DEFAULT '',\n  address TEXT NOT NULL DEFAULT '',\n  notes TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE vehicles (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  client_id INTEGER NOT NULL REFERENCES clients(id),\n  description TEXT NOT NULL,\n  plate TEXT NOT NULL DEFAULT '',\n  year TEXT NOT NULL DEFAULT '',\n  notes TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE orders (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  client_id INTEGER NOT NULL REFERENCES clients(id),\n  vehicle_id INTEGER REFERENCES vehicles(id),\n  service_date TEXT NOT NULL,\n  status TEXT NOT NULL DEFAULT 'aberta',\n  labor_cents INTEGER NOT NULL DEFAULT 0,\n  notes TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL,\n  updated_at INTEGER NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE order_items (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  order_id INTEGER NOT NULL REFERENCES orders(id),\n  description TEXT NOT NULL,\n  qty INTEGER NOT NULL DEFAULT 1,\n  unit_price_cents INTEGER NOT NULL DEFAULT 0,\n  sort INTEGER NOT NULL DEFAULT 0\n);\n--> statement-breakpoint\nCREATE INDEX idx_vehicles_client ON vehicles(client_id);\n--> statement-breakpoint\nCREATE INDEX idx_orders_client ON orders(client_id);\n--> statement-breakpoint\nCREATE INDEX idx_orders_date ON orders(service_date);\n--> statement-breakpoint\nCREATE INDEX idx_items_order ON order_items(order_id);\n"
  },
  {
    "tag": "0003_users_and_sessions",
    "sql": "CREATE TABLE users (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  name TEXT NOT NULL,\n  password_hash TEXT NOT NULL,\n  password_salt TEXT NOT NULL,\n  created_at INTEGER NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE sessions (\n  token TEXT PRIMARY KEY,\n  user_id INTEGER NOT NULL REFERENCES users(id),\n  created_at INTEGER NOT NULL,\n  expires_at INTEGER NOT NULL\n);\n--> statement-breakpoint\nCREATE INDEX idx_sessions_user ON sessions(user_id);\n"
  },
  {
    "tag": "0004_settings_and_order_numbers",
    "sql": "CREATE TABLE settings (\n  id INTEGER PRIMARY KEY,\n  shop_name TEXT NOT NULL DEFAULT 'PK Garagem',\n  owner_name TEXT NOT NULL DEFAULT 'Kerginaldo Fernandes',\n  phone TEXT NOT NULL DEFAULT '88 99245-5910',\n  address TEXT NOT NULL DEFAULT 'Rua Subtenente Santiago, 1482',\n  city TEXT NOT NULL DEFAULT 'Russas – CE',\n  cep TEXT NOT NULL DEFAULT '62900184',\n  logo_blob_key TEXT\n);\n--> statement-breakpoint\nALTER TABLE orders ADD COLUMN number INTEGER NOT NULL DEFAULT 0;\n--> statement-breakpoint\nUPDATE orders SET number = id;\n"
  },
  {
    "tag": "0005_labor_items_per_order",
    "sql": "CREATE TABLE order_labor_items (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  order_id INTEGER NOT NULL REFERENCES orders(id),\n  description TEXT NOT NULL,\n  unit_price_cents INTEGER NOT NULL DEFAULT 0,\n  sort INTEGER NOT NULL DEFAULT 0\n);\n--> statement-breakpoint\nINSERT INTO order_labor_items (order_id, description, unit_price_cents, sort)\nSELECT id, 'Serviço de mão de obra', labor_cents, 0 FROM orders WHERE labor_cents > 0;\n"
  },
  {
    "tag": "0006_user_roles_and_permissions",
    "sql": "ALTER TABLE `users` ADD COLUMN `role` text DEFAULT 'user' NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_create_order` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_edit_order` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_delete_order` integer DEFAULT 0 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_cancel_order` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_create_client` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_edit_client` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_delete_client` integer DEFAULT 0 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_create_vehicle` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_edit_vehicle` integer DEFAULT 1 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_delete_vehicle` integer DEFAULT 0 NOT NULL;\n--> statement-breakpoint\nALTER TABLE `users` ADD COLUMN `perm_edit_settings` integer DEFAULT 0 NOT NULL;\n--> statement-breakpoint\nUPDATE `users` SET `role` = 'admin' WHERE lower(trim(`name`)) IN ('kerginaldo', 'davi', 'kerginaldo fernandes', 'davi fernandes', 'davi fernandes da silva') OR lower(trim(`name`)) LIKE 'kerginaldo %' OR lower(trim(`name`)) LIKE 'davi %';\n"
  },
  {
    "tag": "0007_explicit_admin_roles_reaffirmed",
    "sql": "UPDATE `users` SET `role` = 'admin' WHERE lower(trim(`name`)) IN ('kerginaldo', 'davi', 'kerginaldo fernandes', 'davi fernandes', 'davi fernandes da silva') OR lower(trim(`name`)) LIKE 'kerginaldo %' OR lower(trim(`name`)) LIKE 'davi %';\n"
  },
  {
    "tag": "0008_backup_events_and_auto_backup_settings",
    "sql": "CREATE TABLE `backup_events` (\n  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n  `kind` text NOT NULL,\n  `origin` text NOT NULL,\n  `status` text NOT NULL,\n  `file_name` text DEFAULT '' NOT NULL,\n  `drive_file_id` text,\n  `drive_link` text,\n  `detail` text DEFAULT '' NOT NULL,\n  `created_at` integer NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE `backup_settings` (\n  `id` integer PRIMARY KEY NOT NULL,\n  `auto_enabled` integer DEFAULT 0 NOT NULL,\n  `frequency` text DEFAULT 'weekly' NOT NULL,\n  `updated_at` integer NOT NULL\n);\n"
  },
  {
    "tag": "0009_items_provided_by_client_flag",
    "sql": "ALTER TABLE `order_items` ADD COLUMN `provided_by_client` integer DEFAULT 0 NOT NULL;\n"
  },
  {
    "tag": "0010_order_discount_percents",
    "sql": "ALTER TABLE orders ADD COLUMN parts_discount_bp INTEGER NOT NULL DEFAULT 0;\n--> statement-breakpoint\nALTER TABLE orders ADD COLUMN total_discount_bp INTEGER NOT NULL DEFAULT 0;\n"
  }
];
