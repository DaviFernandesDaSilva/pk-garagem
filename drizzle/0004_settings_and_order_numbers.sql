CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  shop_name TEXT NOT NULL DEFAULT 'PK Garagem',
  owner_name TEXT NOT NULL DEFAULT 'Kerginaldo Fernandes',
  phone TEXT NOT NULL DEFAULT '88 99245-5910',
  address TEXT NOT NULL DEFAULT 'Rua Subtenente Santiago, 1482',
  city TEXT NOT NULL DEFAULT 'Russas – CE',
  cep TEXT NOT NULL DEFAULT '62900184',
  logo_blob_key TEXT
);
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN number INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE orders SET number = id;
