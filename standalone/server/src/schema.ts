import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const clients = sqliteTable("clients", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  address: text("address").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const vehicles = sqliteTable("vehicles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: integer("client_id")
    .notNull()
    .references(() => clients.id),
  description: text("description").notNull(),
  plate: text("plate").notNull().default(""),
  year: text("year").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  number: integer("number").notNull().default(0),
  clientId: integer("client_id")
    .notNull()
    .references(() => clients.id),
  vehicleId: integer("vehicle_id").references(() => vehicles.id),
  serviceDate: text("service_date").notNull(),
  status: text("status", { enum: ["aberta", "concluida", "cancelada"] })
    .notNull()
    .default("aberta"),
  laborCents: integer("labor_cents").notNull().default(0),
  // Descontos em porcentagem, guardados em pontos-base (10% = 1000,
  // 7,5% = 750) pra aceitar casas decimais sem erro de float.
  // partsDiscountBp incide sobre o total das peças cobradas (as
  // fornecidas pelo cliente ficam fora); totalDiscountBp incide sobre
  // (peças já com desconto + mão de obra). Os dois podem coexistir.
  partsDiscountBp: integer("parts_discount_bp").notNull().default(0),
  totalDiscountBp: integer("total_discount_bp").notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const orderItems = sqliteTable("order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  description: text("description").notNull(),
  qty: integer("qty").notNull().default(1),
  unitPriceCents: integer("unit_price_cents").notNull().default(0),
  // 1 = a peça foi fornecida pelo cliente: aparece listada na ordem e no
  // PDF com essa identificação, mas o valor NÃO entra em nenhum total.
  providedByClient: integer("provided_by_client").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

export const orderLaborItems = sqliteTable("order_labor_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id),
  description: text("description").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull().default(0),
  sort: integer("sort").notNull().default(0),
});

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  // "admin" = Kerginaldo e Davi: todas as permissões, gerenciam usuários e
  // senhas. "user" = demais pessoas, com permissões individuais abaixo.
  role: text("role", { enum: ["admin", "user"] })
    .notNull()
    .default("user"),
  // Permissões individuais (0/1), valem só para role "user".
  permCreateOrder: integer("perm_create_order").notNull().default(1),
  permEditOrder: integer("perm_edit_order").notNull().default(1),
  permDeleteOrder: integer("perm_delete_order").notNull().default(0),
  permCancelOrder: integer("perm_cancel_order").notNull().default(1),
  permCreateClient: integer("perm_create_client").notNull().default(1),
  permEditClient: integer("perm_edit_client").notNull().default(1),
  permDeleteClient: integer("perm_delete_client").notNull().default(0),
  permCreateVehicle: integer("perm_create_vehicle").notNull().default(1),
  permEditVehicle: integer("perm_edit_vehicle").notNull().default(1),
  permDeleteVehicle: integer("perm_delete_vehicle").notNull().default(0),
  permEditSettings: integer("perm_edit_settings").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const sessions = sqliteTable("sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

// Registro de cada backup feito (baixado no aparelho ou enviado pro
// Google Drive), manual ou automático, com sucesso ou erro — é a lista
// que a aba Backups mostra pros administradores.
export const backupEvents = sqliteTable("backup_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: ["download", "drive"] }).notNull(),
  origin: text("origin", { enum: ["manual", "automatico"] }).notNull(),
  status: text("status", { enum: ["ok", "erro"] }).notNull(),
  fileName: text("file_name").notNull().default(""),
  driveFileId: text("drive_file_id"),
  driveLink: text("drive_link"),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Configuração do backup automático pro Google Drive (linha única, id=1).
export const backupSettings = sqliteTable("backup_settings", {
  id: integer("id").primaryKey(),
  autoEnabled: integer("auto_enabled").notNull().default(0),
  frequency: text("frequency", { enum: ["daily", "weekly"] })
    .notNull()
    .default("weekly"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  shopName: text("shop_name").notNull().default("PK Auto Center"),
  ownerName: text("owner_name").notNull().default("Kerginaldo Fernandes"),
  phone: text("phone").notNull().default("88 99245-5910"),
  address: text("address").notNull().default("Rua Subtenente Santiago, 1482"),
  city: text("city").notNull().default("Russas – CE"),
  cep: text("cep").notNull().default("62900184"),
  logoBlobKey: text("logo_blob_key"),
});
