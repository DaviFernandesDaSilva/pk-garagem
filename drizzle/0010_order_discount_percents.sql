ALTER TABLE orders ADD COLUMN parts_discount_bp INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN total_discount_bp INTEGER NOT NULL DEFAULT 0;
