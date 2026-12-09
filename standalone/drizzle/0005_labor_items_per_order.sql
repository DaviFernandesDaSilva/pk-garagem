CREATE TABLE order_labor_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  description TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO order_labor_items (order_id, description, unit_price_cents, sort)
SELECT id, 'Serviço de mão de obra', labor_cents, 0 FROM orders WHERE labor_cents > 0;
