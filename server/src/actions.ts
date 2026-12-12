// Actions for PK Auto Center — acesso (login simples), configurações da oficina,
// clientes, veículos, ordens de serviço e relatórios.
// Money is always integer centavos (BRL). Dates are "YYYY-MM-DD" strings in
// the garage's local calendar (America/Sao_Paulo); the client passes its
// local "today" so week/month ranges match what the family sees.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { Privileged } from "@space/privileged";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

type Db = ReturnType<Ctx["db"]>;

// ---------- auth helpers ----------

async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: 100_000, hash: "SHA-256" },
    key,
    256,
  );
  return Buffer.from(bits).toString("base64");
}

function newToken(): string {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
}

async function createSession(db: Db, userId: number): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await db.insert(schema.sessions).values({ token, userId, expiresAt: expires });
  return token;
}

type UserRow = typeof schema.users.$inferSelect;

async function requireUser(db: Db, session: string | undefined): Promise<UserRow> {
  if (!session) throw new Error("Sessão expirada. Entre de novo.");
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.token, session));
  const s = rows[0];
  if (!s || s.expiresAt.getTime() < Date.now()) {
    throw new Error("Sessão expirada. Entre de novo.");
  }
  const users = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, s.userId));
  const user = users[0];
  if (!user) throw new Error("Sessão expirada. Entre de novo.");
  return user;
}

const sessionField = z.string().optional();
// Senha: mínimo de 8 caracteres em TODA criação e troca (cadastro inicial,
// novo usuário e troca de senha seguem a mesma regra).
const passwordField = z
  .string()
  .min(8, "A senha precisa de pelo menos 8 caracteres")
  .max(100);

// ---------- papéis e permissões ----------
// Só Kerginaldo e Davi são administradores: só eles criam usuários, trocam
// senhas (de qualquer usuário, inclusive as próprias — usuário comum não
// troca nenhuma senha, nem a dele), removem usuários e definem as
// permissões dos demais. Administrador tem todas as permissões sempre. Os demais usuários
// têm cada permissão ligada/desligada individualmente pelos administradores,
// e cada ação do sistema exige a permissão dela no servidor (a tela também
// esconde o botão de quem não tem a permissão).

const PERMISSION_KEYS = [
  "createOrder",
  "editOrder",
  "deleteOrder",
  "cancelOrder",
  "createClient",
  "editClient",
  "deleteClient",
  "createVehicle",
  "editVehicle",
  "deleteVehicle",
  "editSettings",
] as const;

type PermissionKey = (typeof PERMISSION_KEYS)[number];

const PERMISSION_COLUMNS: Record<PermissionKey, keyof UserRow> = {
  createOrder: "permCreateOrder",
  editOrder: "permEditOrder",
  deleteOrder: "permDeleteOrder",
  cancelOrder: "permCancelOrder",
  createClient: "permCreateClient",
  editClient: "permEditClient",
  deleteClient: "permDeleteClient",
  createVehicle: "permCreateVehicle",
  editVehicle: "permEditVehicle",
  deleteVehicle: "permDeleteVehicle",
  editSettings: "permEditSettings",
};

const PERMISSION_LABELS: Record<PermissionKey, string> = {
  createOrder: "criar ordens de serviço",
  editOrder: "editar ordens de serviço",
  deleteOrder: "excluir ordens de serviço",
  cancelOrder: "cancelar ordens de serviço",
  createClient: "cadastrar clientes",
  editClient: "editar clientes",
  deleteClient: "excluir clientes",
  createVehicle: "cadastrar veículos",
  editVehicle: "editar veículos",
  deleteVehicle: "excluir veículos",
  editSettings: "mudar as configurações da oficina",
};

const permissionsOut = z.object({
  createOrder: z.boolean(),
  editOrder: z.boolean(),
  deleteOrder: z.boolean(),
  cancelOrder: z.boolean(),
  createClient: z.boolean(),
  editClient: z.boolean(),
  deleteClient: z.boolean(),
  createVehicle: z.boolean(),
  editVehicle: z.boolean(),
  deleteVehicle: z.boolean(),
  editSettings: z.boolean(),
});

function permissionsOf(user: UserRow): z.infer<typeof permissionsOut> {
  const out = {} as Record<PermissionKey, boolean>;
  for (const key of PERMISSION_KEYS) {
    out[key] =
      user.role === "admin"
        ? true
        : Number(user[PERMISSION_COLUMNS[key]]) === 1;
  }
  return out;
}

function toUserOut(user: UserRow): z.infer<typeof userOut> {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    permissions: permissionsOf(user),
  };
}

async function requirePermission(
  db: Db,
  session: string | undefined,
  key: PermissionKey,
): Promise<UserRow> {
  const user = await requireUser(db, session);
  if (user.role === "admin") return user;
  if (Number(user[PERMISSION_COLUMNS[key]]) !== 1) {
    throw new Error(
      `Você não tem permissão para ${PERMISSION_LABELS[key]}. Fale com o Kerginaldo ou com o Davi.`,
    );
  }
  return user;
}

async function requireAdmin(
  db: Db,
  session: string | undefined,
): Promise<UserRow> {
  const user = await requireUser(db, session);
  if (user.role !== "admin") {
    throw new Error(
      "Só os administradores (Kerginaldo e Davi) podem fazer isso.",
    );
  }
  return user;
}

// Administrador é um PAPEL explícito (coluna `role` da tabela users),
// nunca o nome da pessoa: criar um usuário chamado "Davi" ou "Kerginaldo"
// NÃO vira administrador sozinho. Quem define o papel é um administrador,
// na criação do usuário (campo `admin`) ou depois, na tela de usuários
// (ação setUserRole). Kerginaldo e Davi atuais já estão com role="admin"
// gravado (migração 0006 e a 0007, que confere e mantém os dois).
//
// Recuperação de administrador (documentado também na tela de usuários):
// se um administrador esquecer a própria senha, o OUTRO administrador
// troca a senha dele pela ação changePassword — que exige a senha atual
// do usuário alvo como comprovação, digitada com ele presente. Sem essa
// comprovação (a senha atual da pessoa) ninguém troca senha de ninguém:
// não existe redefinição sem prova em nenhuma ação do sistema.

const userOut = z.object({
  id: z.number(),
  name: z.string(),
  role: z.enum(["admin", "user"]),
  permissions: permissionsOut,
});

const loginUserOut = z.object({ id: z.number(), name: z.string() });

// ---------- shared helpers ----------

const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD)");

// ---------- validação de formato (telefone, placa, ano) ----------
// As regras valem na hora de SALVAR: registros antigos com formato
// diferente continuam no sistema e só são conferidos quando editados.

/** Telefone brasileiro: vazio é aceito; preenchido precisa ter DDD +
 *  número (10 dígitos fixo ou 11 celular), com ou sem máscara. */
function checkPhone(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) {
    throw new Error(
      `${label} incompleto: digite DDD + número (ex.: 88 99999-0000).`,
    );
  }
  return trimmed;
}

/** Placa: antiga (ABC-1234 / ABC1234) ou Mercosul (ABC1D23). */
function checkPlate(value: string): string {
  const p = value.trim().toUpperCase();
  if (!p) return "";
  if (/^[A-Z]{3}-?\d{4}$/.test(p) || /^[A-Z]{3}\d[A-Z]\d{2}$/.test(p)) {
    return p;
  }
  throw new Error(
    "Placa fora do formato: use ABC-1234 (antiga) ou ABC1D23 (Mercosul).",
  );
}

/** Ano do veículo: 4 dígitos, entre 1950 e o ano que vem. */
function checkYear(value: string): string {
  const y = value.trim();
  if (!y) return "";
  const max = new Date().getFullYear() + 1;
  if (!/^\d{4}$/.test(y) || Number(y) < 1950 || Number(y) > max) {
    throw new Error(`Ano fora do formato: digite 4 dígitos (1950 a ${max}).`);
  }
  return y;
}

const itemInput = z.object({
  description: z.string().trim().min(1, "Descreva a peça ou produto").max(160),
  qty: z.number().int().min(1).max(999).default(1),
  unitPriceCents: z.number().int().min(0).max(100_000_000),
  // Peça fornecida pelo cliente: fica listada na ordem e no PDF, mas o
  // valor não entra em nenhum total. Backups antigos não têm o campo.
  providedByClient: z.boolean().default(false),
});

const laborInput = z.object({
  description: z.string().trim().min(1, "Descreva o serviço de mão de obra").max(160),
  unitPriceCents: z.number().int().min(0).max(100_000_000),
});

const orderStatus = z.enum(["aberta", "concluida", "cancelada"]);

// Desconto em porcentagem guardado em pontos-base: 10% = 1000,
// 7,5% = 750, 100% = 10000. Backups antigos não têm os campos.
const discountBp = z
  .number()
  .int()
  .min(0, "O desconto não pode ser negativo.")
  .max(10_000, "O desconto pode ser no máximo 100%.")
  .default(0);

const clientOut = z.object({
  id: z.number(),
  name: z.string(),
  phone: z.string(),
  address: z.string(),
  notes: z.string(),
  vehicleCount: z.number(),
  orderCount: z.number(),
});

const vehicleOut = z.object({
  id: z.number(),
  clientId: z.number(),
  description: z.string(),
  plate: z.string(),
  year: z.string(),
  notes: z.string(),
});

const orderOut = z.object({
  id: z.number(),
  number: z.number(),
  clientId: z.number(),
  clientName: z.string(),
  vehicleId: z.number().nullable(),
  vehicleLabel: z.string(),
  serviceDate: z.string(),
  status: orderStatus,
  laborCents: z.number(),
  // Peças cobradas antes do desconto (fornecidas pelo cliente fora),
  // desconto nas peças, peças já com desconto (itemsCents), subtotal
  // (peças com desconto + mão de obra), desconto no total e o total
  // final já com os dois descontos.
  itemsGrossCents: z.number(),
  partsDiscountBp: z.number(),
  partsDiscountCents: z.number(),
  itemsCents: z.number(),
  subtotalCents: z.number(),
  totalDiscountBp: z.number(),
  totalDiscountCents: z.number(),
  totalCents: z.number(),
  itemCount: z.number(),
  notes: z.string(),
});

const okResponse = z.object({ ok: z.literal(true) });

type OrderRow = typeof schema.orders.$inferSelect;

async function itemsTotals(db: Db, orderIds: number[]) {
  const totals = new Map<number, { cents: number; count: number }>();
  if (orderIds.length === 0) return totals;
  const items = await db
    .select()
    .from(schema.orderItems)
    .where(inArray(schema.orderItems.orderId, orderIds));
  for (const it of items) {
    const cur = totals.get(it.orderId) ?? { cents: 0, count: 0 };
    // Peça fornecida pelo cliente entra na contagem de linhas, mas o
    // valor dela não soma em total nenhum (nem produtos, nem geral).
    if (it.providedByClient !== 1) cur.cents += it.qty * it.unitPriceCents;
    cur.count += 1;
    totals.set(it.orderId, cur);
  }
  return totals;
}

/**
 * Conta completa de uma ordem, fonte única de todos os totais (lista,
 * tela da ordem, PDF, resumo e relatórios):
 * 1. desconto nas peças (%) sobre as peças cobradas — as fornecidas
 *    pelo cliente já ficaram fora de `itemsGrossCents`;
 * 2. subtotal = peças com desconto + mão de obra;
 * 3. desconto no total (%) sobre o subtotal;
 * 4. total final = subtotal − desconto no total.
 * Arredondamento: cada desconto é arredondado pro centavo mais próximo.
 * Pros relatórios/resumo, o desconto no total é rateado entre peças e
 * mão de obra na proporção de cada um no subtotal, pra que "peças" +
 * "mão de obra (ganho)" fechem com o total movimentado já com desconto.
 */
function orderMoney(
  row: Pick<OrderRow, "laborCents" | "partsDiscountBp" | "totalDiscountBp">,
  itemsGrossCents: number,
) {
  const partsDiscountCents = Math.round(
    (itemsGrossCents * row.partsDiscountBp) / 10_000,
  );
  const itemsCents = itemsGrossCents - partsDiscountCents;
  const subtotalCents = itemsCents + row.laborCents;
  const totalDiscountCents = Math.round(
    (subtotalCents * row.totalDiscountBp) / 10_000,
  );
  const totalCents = subtotalCents - totalDiscountCents;
  const laborShare =
    subtotalCents > 0
      ? Math.round((totalDiscountCents * row.laborCents) / subtotalCents)
      : 0;
  return {
    itemsGrossCents,
    partsDiscountBp: row.partsDiscountBp,
    partsDiscountCents,
    itemsCents,
    laborCents: row.laborCents,
    subtotalCents,
    totalDiscountBp: row.totalDiscountBp,
    totalDiscountCents,
    totalCents,
    // Valores finais (com os dois descontos) pros agregados.
    reportItemsCents: itemsCents - (totalDiscountCents - laborShare),
    reportLaborCents: row.laborCents - laborShare,
  };
}

async function toOrderOut(
  db: Db,
  rows: OrderRow[],
): Promise<z.infer<typeof orderOut>[]> {
  if (rows.length === 0) return [];
  const totals = await itemsTotals(
    db,
    rows.map((r) => r.id),
  );
  const clientIds = [...new Set(rows.map((r) => r.clientId))];
  const vehicleIds = [
    ...new Set(rows.map((r) => r.vehicleId).filter((v): v is number => v != null)),
  ];
  const clientRows = await db
    .select()
    .from(schema.clients)
    .where(inArray(schema.clients.id, clientIds));
  const vehicleRows =
    vehicleIds.length > 0
      ? await db
          .select()
          .from(schema.vehicles)
          .where(inArray(schema.vehicles.id, vehicleIds))
      : [];
  const clientName = new Map(clientRows.map((c) => [c.id, c.name]));
  const vehicleLabel = new Map(
    vehicleRows.map((v) => [
      v.id,
      v.plate ? `${v.description} · ${v.plate}` : v.description,
    ]),
  );
  return rows.map((r) => {
    const t = totals.get(r.id) ?? { cents: 0, count: 0 };
    const money = orderMoney(r, t.cents);
    return {
      id: r.id,
      number: r.number > 0 ? r.number : r.id,
      clientId: r.clientId,
      clientName: clientName.get(r.clientId) ?? "Cliente removido",
      vehicleId: r.vehicleId,
      vehicleLabel: r.vehicleId ? (vehicleLabel.get(r.vehicleId) ?? "") : "",
      serviceDate: r.serviceDate,
      status: r.status,
      laborCents: money.laborCents,
      itemsGrossCents: money.itemsGrossCents,
      partsDiscountBp: money.partsDiscountBp,
      partsDiscountCents: money.partsDiscountCents,
      itemsCents: money.itemsCents,
      subtotalCents: money.subtotalCents,
      totalDiscountBp: money.totalDiscountBp,
      totalDiscountCents: money.totalDiscountCents,
      totalCents: money.totalCents,
      itemCount: t.count,
      notes: r.notes,
    };
  });
}

function parseDay(s: string): Date {
  const [y = 1970, m = 1, d = 1] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

function fmtDay(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function periodRange(period: "semana" | "mes", today: string) {
  const base = parseDay(today);
  if (period === "semana") {
    const dow = (base.getUTCDay() + 6) % 7; // Monday = 0
    const start = new Date(base);
    start.setUTCDate(base.getUTCDate() - dow);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    const prevEnd = new Date(start);
    prevEnd.setUTCDate(start.getUTCDate() - 1);
    const prevStart = new Date(prevEnd);
    prevStart.setUTCDate(prevEnd.getUTCDate() - 6);
    return {
      start: fmtDay(start),
      end: fmtDay(end),
      prevStart: fmtDay(prevStart),
      prevEnd: fmtDay(prevEnd),
    };
  }
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  const start = new Date(Date.UTC(y, m, 1, 12));
  const end = new Date(Date.UTC(y, m + 1, 0, 12));
  const prevStart = new Date(Date.UTC(y, m - 1, 1, 12));
  const prevEnd = new Date(Date.UTC(y, m, 0, 12));
  return {
    start: fmtDay(start),
    end: fmtDay(end),
    prevStart: fmtDay(prevStart),
    prevEnd: fmtDay(prevEnd),
  };
}

async function replaceItems(
  db: Db,
  orderId: number,
  items: z.infer<typeof itemInput>[],
) {
  const statements: BatchItem<"sqlite">[] = [
    db.delete(schema.orderItems).where(eq(schema.orderItems.orderId, orderId)),
    ...items.map((it, i) =>
      db.insert(schema.orderItems).values({
        orderId,
        description: it.description,
        qty: it.qty,
        unitPriceCents: it.unitPriceCents,
        providedByClient: it.providedByClient ? 1 : 0,
        sort: i,
      }),
    ),
  ];
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

async function replaceLaborItems(
  db: Db,
  orderId: number,
  laborItems: z.infer<typeof laborInput>[],
) {
  const statements: BatchItem<"sqlite">[] = [
    db
      .delete(schema.orderLaborItems)
      .where(eq(schema.orderLaborItems.orderId, orderId)),
    ...laborItems.map((it, i) =>
      db.insert(schema.orderLaborItems).values({
        orderId,
        description: it.description,
        unitPriceCents: it.unitPriceCents,
        sort: i,
      }),
    ),
  ];
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

type SettingsRow = typeof schema.settings.$inferSelect;

async function ensureSettings(db: Db): Promise<SettingsRow> {
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1));
  const existing = rows[0];
  if (existing) return existing;
  await db.insert(schema.settings).values({ id: 1 });
  const created = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1));
  const row = created[0];
  if (!row) throw new Error("Não foi possível carregar as configurações.");
  return row;
}

const settingsOut = z.object({
  shopName: z.string(),
  ownerName: z.string(),
  phone: z.string(),
  address: z.string(),
  city: z.string(),
  cep: z.string(),
  logoUrl: z.string().nullable(),
});

async function toSettingsOut(
  ctx: Ctx,
  row: SettingsRow,
): Promise<z.infer<typeof settingsOut>> {
  return {
    shopName: row.shopName,
    ownerName: row.ownerName,
    phone: row.phone,
    address: row.address,
    city: row.city,
    cep: row.cep,
    logoUrl: row.logoBlobKey ? await ctx.blobs.getUrl(row.logoBlobKey) : null,
  };
}

// Formato do arquivo de backup (exportBackup / importBackup). Estrito o
// bastante pra recusar arquivo estranho, sem exigir os campos que só
// servem de leitura (settings/usuários são ignorados na restauração).
const backupSchema = z.object({
  format: z.literal("pk-garagem-backup"),
  version: z.number().int().min(1).max(99),
  clients: z
    .array(
      z.object({
        id: z.number().int().positive(),
        name: z.string().trim().min(1).max(120),
        phone: z.string().max(30).default(""),
        address: z.string().max(200).default(""),
        notes: z.string().max(500).default(""),
      }),
    )
    .max(100_000)
    .default([]),
  vehicles: z
    .array(
      z.object({
        id: z.number().int().positive(),
        clientId: z.number().int().positive(),
        description: z.string().trim().min(1).max(120),
        plate: z.string().max(12).default(""),
        year: z.string().max(10).default(""),
        notes: z.string().max(300).default(""),
      }),
    )
    .max(100_000)
    .default([]),
  orders: z
    .array(
      z.object({
        id: z.number().int().positive(),
        number: z.number().int().min(0).default(0),
        clientId: z.number().int().positive(),
        vehicleId: z.number().int().positive().nullable().default(null),
        serviceDate: dateStr,
        status: orderStatus.default("aberta"),
        partsDiscountBp: discountBp,
        totalDiscountBp: discountBp,
        notes: z.string().max(1000).default(""),
        items: z.array(itemInput).max(100).default([]),
        laborItems: z.array(laborInput).max(100).default([]),
      }),
    )
    .max(100_000)
    .default([]),
});

// ---------- backup: helpers compartilhados ----------

/** Monta o JSON completo do backup (mesmo conteúdo do exportBackup). */
async function buildBackupJson(
  db: Db,
): Promise<{ backupJson: string; exportedAt: string }> {
  const settingsRow = await ensureSettings(db);
  const clientRows = await db
    .select()
    .from(schema.clients)
    .orderBy(asc(schema.clients.id));
  const vehicleRows = await db
    .select()
    .from(schema.vehicles)
    .orderBy(asc(schema.vehicles.id));
  const orderRows = await db
    .select()
    .from(schema.orders)
    .orderBy(asc(schema.orders.id));
  const itemRows = await db
    .select()
    .from(schema.orderItems)
    .orderBy(asc(schema.orderItems.orderId), asc(schema.orderItems.sort));
  const laborRows = await db
    .select()
    .from(schema.orderLaborItems)
    .orderBy(
      asc(schema.orderLaborItems.orderId),
      asc(schema.orderLaborItems.sort),
    );
  const userRows = await db
    .select()
    .from(schema.users)
    .orderBy(asc(schema.users.id));
  const exportedAt = new Date().toISOString();
  const backup = {
    app: settingsRow.shopName?.trim() || "PK Auto Center",
    format: "pk-garagem-backup",
    version: 1,
    exportedAt,
    settings: {
      shopName: settingsRow.shopName,
      ownerName: settingsRow.ownerName,
      phone: settingsRow.phone,
      address: settingsRow.address,
      city: settingsRow.city,
      cep: settingsRow.cep,
      hasLogo: settingsRow.logoBlobKey != null,
    },
    clients: clientRows.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      address: c.address,
      notes: c.notes,
      createdAt: c.createdAt.toISOString(),
    })),
    vehicles: vehicleRows.map((v) => ({
      id: v.id,
      clientId: v.clientId,
      description: v.description,
      plate: v.plate,
      year: v.year,
      notes: v.notes,
      createdAt: v.createdAt.toISOString(),
    })),
    orders: orderRows.map((o) => ({
      id: o.id,
      number: o.number,
      clientId: o.clientId,
      vehicleId: o.vehicleId,
      serviceDate: o.serviceDate,
      status: o.status,
      partsDiscountBp: o.partsDiscountBp,
      totalDiscountBp: o.totalDiscountBp,
      notes: o.notes,
      createdAt: o.createdAt.toISOString(),
      items: itemRows
        .filter((it) => it.orderId === o.id)
        .map((it) => ({
          description: it.description,
          qty: it.qty,
          unitPriceCents: it.unitPriceCents,
          providedByClient: it.providedByClient === 1,
        })),
      laborItems: laborRows
        .filter((it) => it.orderId === o.id)
        .map((it) => ({
          description: it.description,
          unitPriceCents: it.unitPriceCents,
        })),
    })),
    // Usuários SEM senha, hash ou salt — o backup nunca carrega
    // credencial. Restaurar não recria senhas (ver importBackup).
    users: userRows.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      permissions: permissionsOf(u),
    })),
  };
  return { backupJson: JSON.stringify(backup, null, 2), exportedAt };
}

/** Nome do arquivo de backup com data (e hora, pros envios ao Drive). */
function backupFileName(exportedAtIso: string, withTime: boolean): string {
  const d = new Date(exportedAtIso);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  if (!withTime) return `pk-garagem-backup-${date}.json`;
  return `pk-garagem-backup-${date}-${get("hour")}${get("minute")}${get("second")}.json`;
}

async function recordBackupEvent(
  db: Db,
  event: {
    kind: "download" | "drive";
    origin: "manual" | "automatico";
    status: "ok" | "erro";
    fileName: string;
    driveFileId?: string | null;
    driveLink?: string | null;
    detail?: string;
  },
): Promise<void> {
  await db.insert(schema.backupEvents).values({
    kind: event.kind,
    origin: event.origin,
    status: event.status,
    fileName: event.fileName,
    driveFileId: event.driveFileId ?? null,
    driveLink: event.driveLink ?? null,
    detail: (event.detail ?? "").slice(0, 500),
  });
}

type BackupSettingsRow = typeof schema.backupSettings.$inferSelect;

async function ensureBackupSettings(db: Db): Promise<BackupSettingsRow> {
  const rows = await db
    .select()
    .from(schema.backupSettings)
    .where(eq(schema.backupSettings.id, 1));
  const existing = rows[0];
  if (existing) return existing;
  await db.insert(schema.backupSettings).values({ id: 1 });
  const created = await db
    .select()
    .from(schema.backupSettings)
    .where(eq(schema.backupSettings.id, 1));
  const row = created[0];
  if (!row) throw new Error("Não foi possível carregar as configurações de backup.");
  return row;
}

const backupEventOut = z.object({
  id: z.number(),
  kind: z.enum(["download", "drive"]),
  origin: z.enum(["manual", "automatico"]),
  status: z.enum(["ok", "erro"]),
  fileName: z.string(),
  driveLink: z.string().nullable(),
  detail: z.string(),
  createdAt: z.string(),
});

/**
 * Envia o backup atual pro Google Drive (pasta "PK Garagem - Backups")
 * pela função privilegiada e registra o resultado na lista de backups.
 * Usado pelo botão manual e pelo agendamento automático.
 */
async function sendBackupToDrive(
  ctx: Ctx,
  db: Db,
  origin: "manual" | "automatico",
): Promise<{ fileName: string; webViewLink: string | null }> {
  const { backupJson, exportedAt } = await buildBackupJson(db);
  const fileName = backupFileName(exportedAt, true);
  try {
    const res = await ctx.executePrivileged(Privileged.uploadBackupToDrive, {
      fileName,
      contentBase64: Buffer.from(backupJson, "utf8").toString("base64"),
    });
    await recordBackupEvent(db, {
      kind: "drive",
      origin,
      status: "ok",
      fileName,
      driveFileId: res.fileId,
      driveLink: res.webViewLink,
    });
    return { fileName, webViewLink: res.webViewLink };
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Erro desconhecido ao enviar pro Drive.";
    await recordBackupEvent(db, {
      kind: "drive",
      origin,
      status: "erro",
      fileName,
      detail: message,
    });
    throw new Error(
      `Não foi possível salvar o backup no Google Drive. ${message}`,
    );
  }
}

export const Actions = {
  // ---------- acesso ----------

  getAccessState: defineAction({
    description: "Diz se o sistema já tem usuários cadastrados (primeiro acesso) ou não, e o nome do aplicativo (o nome da oficina das Configurações) pra tela de login.",
    request: z.object({}),
    response: z.object({ hasUsers: z.boolean(), appName: z.string() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users);
      const settingsRow = await ensureSettings(db);
      return {
        hasUsers: rows.length > 0,
        appName: settingsRow.shopName?.trim() || "PK Auto Center",
      };
    },
  }),

  setupUsers: defineAction({
    description:
      "Primeiro acesso: cadastra os usuários da família (nome e senha de cada um) e já entra com o primeiro.",
    request: z.object({
      users: z
        .array(
          z.object({
            name: z.string().trim().min(1, "Informe o nome").max(80),
            password: passwordField,
            // Papel explícito, marcado na tela de cadastro inicial.
            admin: z.boolean().default(false),
          }),
        )
        .min(1)
        .max(10),
    }),
    response: z.object({ token: z.string(), user: userOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.users);
      if (existing.length > 0) {
        throw new Error("Os usuários já foram cadastrados. Faça login.");
      }
      if (!args.users.some((u) => u.admin)) {
        throw new Error(
          "Marque pelo menos uma pessoa como administrador — sem administrador ninguém consegue trocar senhas nem gerenciar usuários.",
        );
      }
      let first: UserRow | null = null;
      for (const u of args.users) {
        const salt = crypto.randomUUID();
        const inserted = await db
          .insert(schema.users)
          .values({
            name: u.name,
            passwordSalt: salt,
            passwordHash: await hashPassword(u.password, salt),
            role: u.admin ? ("admin" as const) : ("user" as const),
          })
          .returning();
        const row = inserted[0];
        if (row && first == null) first = row;
      }
      if (first == null) throw new Error("Não foi possível cadastrar.");
      const token = await createSession(db, first.id);
      return { token, user: toUserOut(first) };
    },
  }),

  listLoginUsers: defineAction({
    description: "Lista os nomes dos usuários para a tela de login (sem senhas).",
    request: z.object({}),
    response: z.object({ users: z.array(loginUserOut) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.users)
        .orderBy(asc(schema.users.id));
      return { users: rows.map((u) => ({ id: u.id, name: u.name })) };
    },
  }),

  login: defineAction({
    description: "Entra no sistema com o usuário escolhido e a senha dele.",
    request: z.object({
      userId: z.number().int().positive(),
      password: z.string().min(1).max(100),
    }),
    response: z.object({ token: z.string(), user: userOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.userId));
      const user = rows[0];
      if (!user) throw new Error("Usuário não encontrado.");
      const hash = await hashPassword(args.password, user.passwordSalt);
      if (hash !== user.passwordHash) {
        throw new Error("Senha incorreta. Tente de novo.");
      }
      const token = await createSession(db, user.id);
      return { token, user: toUserOut(user) };
    },
  }),

  me: defineAction({
    description: "Retorna o usuário dono da sessão atual, com o papel (administrador ou não) e as permissões dele (ou erro se a sessão expirou).",
    request: z.object({ session: sessionField }),
    response: z.object({ user: userOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(db, args.session);
      return { user: toUserOut(user) };
    },
  }),

  logout: defineAction({
    description: "Encerra a sessão atual.",
    request: z.object({ session: sessionField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      if (args.session) {
        await db
          .delete(schema.sessions)
          .where(eq(schema.sessions.token, args.session));
      }
      return { ok: true as const };
    },
  }),

  listUsers: defineAction({
    description: "Lista todos os usuários com papel e permissões (só administradores, para a tela de gerenciamento de usuários).",
    request: z.object({ session: sessionField }),
    response: z.object({ users: z.array(userOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      const rows = await db
        .select()
        .from(schema.users)
        .orderBy(asc(schema.users.id));
      return { users: rows.map((u) => toUserOut(u)) };
    },
  }),

  addUser: defineAction({
    description: "Adiciona um novo usuário com nome e senha de no mínimo 8 caracteres (só administradores). O papel de administrador só entra se o administrador marcar a opção — nunca pelo nome.",
    request: z.object({
      session: sessionField,
      name: z.string().trim().min(1, "Informe o nome").max(80),
      password: passwordField,
      // Papel explícito: só vira administrador se marcado aqui (ou depois,
      // pela ação setUserRole). O nome da pessoa não define o papel.
      makeAdmin: z.boolean().default(false),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      const salt = crypto.randomUUID();
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          passwordSalt: salt,
          passwordHash: await hashPassword(args.password, salt),
          role: args.makeAdmin ? ("admin" as const) : ("user" as const),
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Não foi possível adicionar o usuário.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  setUserPermissions: defineAction({
    description:
      "Define as permissões de um usuário comum, uma a uma (só administradores; administradores têm todas as permissões e não são alterados aqui).",
    request: z.object({
      session: sessionField,
      userId: z.number().int().positive(),
      permissions: permissionsOut,
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.userId));
      const target = rows[0];
      if (!target) throw new Error("Usuário não encontrado.");
      if (target.role === "admin") {
        throw new Error(
          "Administrador tem todas as permissões — não dá pra desligar nenhuma.",
        );
      }
      const p = args.permissions;
      const bit = (b: boolean) => (b ? 1 : 0);
      await db
        .update(schema.users)
        .set({
          permCreateOrder: bit(p.createOrder),
          permEditOrder: bit(p.editOrder),
          permDeleteOrder: bit(p.deleteOrder),
          permCancelOrder: bit(p.cancelOrder),
          permCreateClient: bit(p.createClient),
          permEditClient: bit(p.editClient),
          permDeleteClient: bit(p.deleteClient),
          permCreateVehicle: bit(p.createVehicle),
          permEditVehicle: bit(p.editVehicle),
          permDeleteVehicle: bit(p.deleteVehicle),
          permEditSettings: bit(p.editSettings),
        })
        .where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  setUserRole: defineAction({
    description:
      "Define o papel de um usuário (administrador ou usuário comum) — campo explícito, só administradores. Não deixa tirar o papel do próprio usuário nem deixar o sistema sem nenhum administrador.",
    request: z.object({
      session: sessionField,
      userId: z.number().int().positive(),
      role: z.enum(["admin", "user"]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const meUser = await requireAdmin(db, args.session);
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.userId));
      const target = rows[0];
      if (!target) throw new Error("Usuário não encontrado.");
      if (target.role === args.role) return { ok: true as const };
      if (args.role === "user") {
        if (target.id === meUser.id) {
          throw new Error(
            "Você não pode tirar o seu próprio papel de administrador. Peça pro outro administrador fazer isso.",
          );
        }
        const admins = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.role, "admin"));
        if (admins.length <= 1) {
          throw new Error(
            "O sistema precisa de pelo menos um administrador — não dá pra remover o último.",
          );
        }
      }
      await db
        .update(schema.users)
        .set({ role: args.role })
        .where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  changePassword: defineAction({
    description:
      "Troca a senha de um usuário: SÓ administradores (Kerginaldo e Davi) — usuário comum não troca nenhuma senha, nem a própria. Exige a senha atual do usuário alvo como comprovação, a senha nova com no mínimo 8 caracteres e a confirmação igual à senha nova. É também o caminho de recuperação de um administrador: o outro administrador faz a troca com o dono da senha presente digitando a senha atual dele.",
    request: z.object({
      session: sessionField,
      userId: z.number().int().positive(),
      currentPassword: z
        .string()
        .min(1, "Digite a senha atual")
        .max(100),
      newPassword: z
        .string()
        .min(8, "A senha nova precisa de pelo menos 8 caracteres")
        .max(100),
      confirmPassword: z
        .string()
        .min(1, "Confirme a senha nova")
        .max(100),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      // Só administrador troca senha — de qualquer usuário, inclusive a
      // própria. Usuário comum é recusado aqui mesmo que chame a ação
      // direto, sem passar pela tela.
      await requireAdmin(db, args.session);
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.userId));
      const target = rows[0];
      if (!target) throw new Error("Usuário não encontrado.");
      const currentHash = await hashPassword(
        args.currentPassword,
        target.passwordSalt,
      );
      if (currentHash !== target.passwordHash) {
        throw new Error(
          "A senha atual está incorreta. Confira a senha atual da pessoa e tente de novo.",
        );
      }
      if (args.newPassword !== args.confirmPassword) {
        throw new Error("A confirmação não bate com a senha nova.");
      }
      if (args.newPassword === args.currentPassword) {
        throw new Error("A senha nova precisa ser diferente da senha atual.");
      }
      const salt = crypto.randomUUID();
      await db
        .update(schema.users)
        .set({
          passwordSalt: salt,
          passwordHash: await hashPassword(args.newPassword, salt),
        })
        .where(eq(schema.users.id, args.userId));
      // Encerra as outras sessões desse usuário; se o administrador trocou
      // a própria senha, a sessão atual dele é mantida.
      const userSessions = await db
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.userId, args.userId));
      for (const s of userSessions) {
        if (s.token !== args.session) {
          await db
            .delete(schema.sessions)
            .where(eq(schema.sessions.token, s.token));
        }
      }
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteUser: defineAction({
    description: "Remove um usuário do sistema (só administradores; não pode ser o próprio usuário logado).",
    request: z.object({
      session: sessionField,
      userId: z.number().int().positive(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const meUser = await requireAdmin(db, args.session);
      if (meUser.id === args.userId) {
        throw new Error("Você não pode excluir o seu próprio usuário.");
      }
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.userId, args.userId));
      await db.delete(schema.users).where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- configurações ----------

  getSettings: defineAction({
    description: "Lê as informações da oficina usadas no cabeçalho das ordens (nome, responsável, telefone, endereço, CEP e logo).",
    request: z.object({ session: sessionField }),
    response: z.object({ settings: settingsOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      const row = await ensureSettings(db);
      return { settings: await toSettingsOut(ctx, row) };
    },
  }),

  saveSettings: defineAction({
    description: "Atualiza as informações da oficina (cabeçalho das ordens de serviço).",
    request: z.object({
      session: sessionField,
      shopName: z.string().trim().min(1, "Informe o nome da oficina").max(80),
      ownerName: z.string().trim().max(80).default(""),
      phone: z.string().trim().max(30).default(""),
      address: z.string().trim().max(160).default(""),
      city: z.string().trim().max(60).default(""),
      cep: z.string().trim().max(12).default(""),
    }),
    response: z.object({ settings: settingsOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "editSettings");
      await ensureSettings(db);
      await db
        .update(schema.settings)
        .set({
          shopName: args.shopName,
          ownerName: args.ownerName,
          phone: checkPhone(args.phone, "Telefone da oficina"),
          address: args.address,
          city: args.city,
          cep: args.cep,
        })
        .where(eq(schema.settings.id, 1));
      const row = await ensureSettings(db);
      ctx.invalidateQueries();
      return { settings: await toSettingsOut(ctx, row) };
    },
  }),

  uploadLogo: defineAction({
    description: "Envia ou troca a logo da oficina (imagem PNG, JPG ou WebP).",
    request: z.object({
      session: sessionField,
      dataBase64: z.string().min(1).max(9_000_000),
      mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
    }),
    response: z.object({ logoUrl: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "editSettings");
      await ensureSettings(db);
      const key = `logo-${Date.now()}`;
      const bytes = Buffer.from(args.dataBase64, "base64");
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      await db
        .update(schema.settings)
        .set({ logoBlobKey: key })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { logoUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  removeLogo: defineAction({
    description: "Remove a logo da oficina (volta a usar só o nome em texto).",
    request: z.object({ session: sessionField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "editSettings");
      await ensureSettings(db);
      await db
        .update(schema.settings)
        .set({ logoBlobKey: null })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- clientes ----------

  listClients: defineAction({
    description: "Lista todos os clientes da oficina com contagem de carros e ordens.",
    request: z.object({ session: sessionField }),
    response: z.object({ clients: z.array(clientOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      const rows = await db
        .select()
        .from(schema.clients)
        .orderBy(asc(schema.clients.name));
      const veh = await db.select().from(schema.vehicles);
      const ord = await db.select().from(schema.orders);
      const vCount = new Map<number, number>();
      for (const v of veh) vCount.set(v.clientId, (vCount.get(v.clientId) ?? 0) + 1);
      const oCount = new Map<number, number>();
      for (const o of ord)
        if (o.status !== "cancelada")
          oCount.set(o.clientId, (oCount.get(o.clientId) ?? 0) + 1);
      return {
        clients: rows.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          address: c.address,
          notes: c.notes,
          vehicleCount: vCount.get(c.id) ?? 0,
          orderCount: oCount.get(c.id) ?? 0,
        })),
      };
    },
  }),

  saveClient: defineAction({
    description: "Cadastra um cliente novo ou atualiza um existente.",
    request: z.object({
      session: sessionField,
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1, "Informe o nome do cliente").max(120),
      phone: z.string().trim().max(30).default(""),
      address: z.string().trim().max(200).default(""),
      notes: z.string().trim().max(500).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(
        db,
        args.session,
        args.id ? "editClient" : "createClient",
      );
      const values = {
        name: args.name,
        phone: checkPhone(args.phone, "Telefone"),
        address: args.address,
        notes: args.notes,
      };
      if (args.id) {
        await db
          .update(schema.clients)
          .set(values)
          .where(eq(schema.clients.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const inserted = await db
        .insert(schema.clients)
        .values(values)
        .returning({ id: schema.clients.id });
      const row = inserted[0];
      if (!row) throw new Error("Não foi possível salvar o cliente.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteClient: defineAction({
    description: "Exclui um cliente e os carros dele (só se ele não tiver ordens).",
    request: z.object({ session: sessionField, id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "deleteClient");
      const orders = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.clientId, args.id));
      if (orders.length > 0) {
        throw new Error(
          "Este cliente já tem ordens de serviço e não pode ser excluído.",
        );
      }
      await db
        .delete(schema.vehicles)
        .where(eq(schema.vehicles.clientId, args.id));
      await db.delete(schema.clients).where(eq(schema.clients.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  restoreClient: defineAction({
    description:
      "Desfaz a exclusão de um cliente: restaura o cliente e os carros dele com os mesmos dados de antes.",
    request: z.object({
      session: sessionField,
      client: z.object({
        id: z.number().int().positive(),
        name: z.string().trim().min(1).max(120),
        phone: z.string().trim().max(30).default(""),
        address: z.string().trim().max(200).default(""),
        notes: z.string().trim().max(500).default(""),
      }),
      vehicles: z
        .array(
          z.object({
            id: z.number().int().positive(),
            description: z.string().trim().min(1).max(120),
            plate: z.string().trim().max(12).default(""),
            year: z.string().trim().max(10).default(""),
            notes: z.string().trim().max(300).default(""),
          }),
        )
        .max(100)
        .default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "deleteClient");
      const existing = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.client.id));
      if (existing.length > 0) {
        throw new Error("Este cliente já foi restaurado.");
      }
      await db.insert(schema.clients).values({
        id: args.client.id,
        name: args.client.name,
        phone: args.client.phone,
        address: args.client.address,
        notes: args.client.notes,
      });
      for (const v of args.vehicles) {
        const clash = await db
          .select()
          .from(schema.vehicles)
          .where(eq(schema.vehicles.id, v.id));
        if (clash.length > 0) continue;
        await db.insert(schema.vehicles).values({
          id: v.id,
          clientId: args.client.id,
          description: v.description,
          plate: v.plate,
          year: v.year,
          notes: v.notes,
        });
      }
      ctx.invalidateQueries();
      return { id: args.client.id };
    },
  }),

  // ---------- veículos ----------

  listVehicles: defineAction({
    description: "Lista os carros de um cliente (ou todos, sem filtro).",
    request: z.object({
      session: sessionField,
      clientId: z.number().int().positive().optional(),
    }),
    response: z.object({ vehicles: z.array(vehicleOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      const rows = args.clientId
        ? await db
            .select()
            .from(schema.vehicles)
            .where(eq(schema.vehicles.clientId, args.clientId))
            .orderBy(asc(schema.vehicles.description))
        : await db
            .select()
            .from(schema.vehicles)
            .orderBy(asc(schema.vehicles.description));
      return {
        vehicles: rows.map((v) => ({
          id: v.id,
          clientId: v.clientId,
          description: v.description,
          plate: v.plate,
          year: v.year,
          notes: v.notes,
        })),
      };
    },
  }),

  saveVehicle: defineAction({
    description: "Cadastra um carro novo para um cliente ou atualiza um existente.",
    request: z.object({
      session: sessionField,
      id: z.number().int().positive().optional(),
      clientId: z.number().int().positive(),
      description: z
        .string()
        .trim()
        .min(1, "Descreva o carro (ex.: Corolla 2000)")
        .max(120),
      plate: z.string().trim().max(12).default(""),
      year: z.string().trim().max(10).default(""),
      notes: z.string().trim().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(
        db,
        args.session,
        args.id ? "editVehicle" : "createVehicle",
      );
      const values = {
        clientId: args.clientId,
        description: args.description,
        plate: checkPlate(args.plate),
        year: checkYear(args.year),
        notes: args.notes,
      };
      if (args.id) {
        await db
          .update(schema.vehicles)
          .set(values)
          .where(eq(schema.vehicles.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const inserted = await db
        .insert(schema.vehicles)
        .values(values)
        .returning({ id: schema.vehicles.id });
      const row = inserted[0];
      if (!row) throw new Error("Não foi possível salvar o carro.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteVehicle: defineAction({
    description: "Exclui um carro de cliente (as ordens antigas dele são mantidas sem o carro).",
    request: z.object({ session: sessionField, id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "deleteVehicle");
      await db
        .update(schema.orders)
        .set({ vehicleId: null })
        .where(eq(schema.orders.vehicleId, args.id));
      await db.delete(schema.vehicles).where(eq(schema.vehicles.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  restoreVehicle: defineAction({
    description:
      "Desfaz a exclusão de um carro: restaura o veículo com os mesmos dados de antes.",
    request: z.object({
      session: sessionField,
      vehicle: z.object({
        id: z.number().int().positive(),
        clientId: z.number().int().positive(),
        description: z.string().trim().min(1).max(120),
        plate: z.string().trim().max(12).default(""),
        year: z.string().trim().max(10).default(""),
        notes: z.string().trim().max(300).default(""),
      }),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "deleteVehicle");
      const existing = await db
        .select()
        .from(schema.vehicles)
        .where(eq(schema.vehicles.id, args.vehicle.id));
      if (existing.length > 0) {
        throw new Error("Este carro já foi restaurado.");
      }
      const owner = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.vehicle.clientId));
      if (owner.length === 0) {
        throw new Error("O cliente deste carro não existe mais.");
      }
      await db.insert(schema.vehicles).values({
        id: args.vehicle.id,
        clientId: args.vehicle.clientId,
        description: args.vehicle.description,
        plate: args.vehicle.plate,
        year: args.vehicle.year,
        notes: args.vehicle.notes,
      });
      ctx.invalidateQueries();
      return { id: args.vehicle.id };
    },
  }),

  // ---------- ordens ----------

  listOrders: defineAction({
    description:
      "Lista as ordens de serviço, mais recentes primeiro, com totais calculados. Filtros opcionais: situação, cliente, data exata da ordem, telefone do cliente (só os dígitos importam) e texto livre — que procura em cliente, carro, número, observações e nas descrições das peças e dos serviços de mão de obra da ordem.",
    request: z.object({
      session: sessionField,
      status: orderStatus.optional(),
      clientId: z.number().int().positive().optional(),
      date: dateStr.optional(),
      phone: z.string().trim().max(30).optional(),
      text: z.string().trim().max(120).optional(),
      limit: z.number().int().positive().max(300).default(100),
    }),
    response: z.object({ orders: z.array(orderOut) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      let rows = await db
        .select()
        .from(schema.orders)
        .orderBy(desc(schema.orders.serviceDate), desc(schema.orders.id));
      if (args.status) rows = rows.filter((r) => r.status === args.status);
      if (args.clientId) rows = rows.filter((r) => r.clientId === args.clientId);
      if (args.date) rows = rows.filter((r) => r.serviceDate === args.date);

      const phoneDigits = (args.phone ?? "").replace(/\D/g, "");
      const q = (args.text ?? "").trim().toLowerCase();
      if (phoneDigits.length >= 2 || q) {
        // Telefone e texto livre precisam dos dados do cliente e das
        // descrições das peças/serviços de cada ordem candidata.
        const clientRows = await db.select().from(schema.clients);
        const clientById = new Map(clientRows.map((c) => [c.id, c]));
        if (phoneDigits.length >= 2) {
          rows = rows.filter((r) =>
            (clientById.get(r.clientId)?.phone ?? "")
              .replace(/\D/g, "")
              .includes(phoneDigits),
          );
        }
        if (q) {
          const ids = rows.map((r) => r.id);
          const [outs, itemRows, laborRows] = await Promise.all([
            toOrderOut(db, rows),
            ids.length > 0
              ? db
                  .select()
                  .from(schema.orderItems)
                  .where(inArray(schema.orderItems.orderId, ids))
              : Promise.resolve([] as (typeof schema.orderItems.$inferSelect)[]),
            ids.length > 0
              ? db
                  .select()
                  .from(schema.orderLaborItems)
                  .where(inArray(schema.orderLaborItems.orderId, ids))
              : Promise.resolve(
                  [] as (typeof schema.orderLaborItems.$inferSelect)[],
                ),
          ]);
          const outById = new Map(outs.map((o) => [o.id, o]));
          const partsByOrder = new Map<number, string[]>();
          for (const it of itemRows) {
            const list = partsByOrder.get(it.orderId) ?? [];
            list.push(it.description.toLowerCase());
            partsByOrder.set(it.orderId, list);
          }
          for (const it of laborRows) {
            const list = partsByOrder.get(it.orderId) ?? [];
            list.push(it.description.toLowerCase());
            partsByOrder.set(it.orderId, list);
          }
          const qDigits = q.replace(/\D/g, "");
          rows = rows.filter((r) => {
            const out = outById.get(r.id);
            if (!out) return false;
            if (out.clientName.toLowerCase().includes(q)) return true;
            if (out.vehicleLabel.toLowerCase().includes(q)) return true;
            if (String(out.number).includes(q)) return true;
            if (out.notes.toLowerCase().includes(q)) return true;
            if (
              qDigits.length >= 2 &&
              (clientById.get(r.clientId)?.phone ?? "")
                .replace(/\D/g, "")
                .includes(qDigits)
            )
              return true;
            return (partsByOrder.get(r.id) ?? []).some((d) => d.includes(q));
          });
        }
      }
      rows = rows.slice(0, args.limit);
      return { orders: await toOrderOut(db, rows) };
    },
  }),

  getOrder: defineAction({
    description: "Busca uma ordem de serviço completa, com as peças e os serviços de mão de obra lançados.",
    request: z.object({ session: sessionField, id: z.number().int().positive() }),
    response: z.object({
      order: orderOut,
      items: z.array(
        z.object({
          id: z.number(),
          description: z.string(),
          qty: z.number(),
          unitPriceCents: z.number(),
          providedByClient: z.boolean(),
        }),
      ),
      laborItems: z.array(
        z.object({
          id: z.number(),
          description: z.string(),
          unitPriceCents: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      const rows = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.id));
      const row = rows[0];
      if (!row) throw new Error("Ordem de serviço não encontrada.");
      const [order] = await toOrderOut(db, [row]);
      if (!order) throw new Error("Ordem de serviço não encontrada.");
      const items = await db
        .select()
        .from(schema.orderItems)
        .where(eq(schema.orderItems.orderId, args.id))
        .orderBy(asc(schema.orderItems.sort));
      const laborRows = await db
        .select()
        .from(schema.orderLaborItems)
        .where(eq(schema.orderLaborItems.orderId, args.id))
        .orderBy(asc(schema.orderLaborItems.sort));
      return {
        order,
        items: items.map((it) => ({
          id: it.id,
          description: it.description,
          qty: it.qty,
          unitPriceCents: it.unitPriceCents,
          providedByClient: it.providedByClient === 1,
        })),
        laborItems: laborRows.map((it) => ({
          id: it.id,
          description: it.description,
          unitPriceCents: it.unitPriceCents,
        })),
      };
    },
  }),

  saveOrder: defineAction({
    description:
      "Cria ou atualiza uma ordem de serviço com cliente, carro, peças, valores, serviços de mão de obra (nome e valor de cada um) e descontos em porcentagem (nas peças e/ou no total, em pontos-base: 10% = 1000). Ordem nova recebe o próximo número sequencial.",
    request: z.object({
      session: sessionField,
      id: z.number().int().positive().optional(),
      clientId: z.number().int().positive(),
      vehicleId: z.number().int().positive().nullable().default(null),
      serviceDate: dateStr,
      status: orderStatus.default("aberta"),
      partsDiscountBp: discountBp,
      totalDiscountBp: discountBp,
      notes: z.string().trim().max(1000).default(""),
      items: z.array(itemInput).max(100).default([]),
      laborItems: z.array(laborInput).max(100).default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(
        db,
        args.session,
        args.id ? "editOrder" : "createOrder",
      );
      // Ordem vazia não salva: precisa de pelo menos uma peça/produto ou
      // um serviço de mão de obra. (As linhas já chegam validadas pelo
      // itemInput/laborInput: descrição vazia com valor é erro de schema,
      // nunca descarte silencioso.)
      if (args.items.length === 0 && args.laborItems.length === 0) {
        throw new Error(
          "A ordem está vazia: adicione pelo menos uma peça/produto ou um serviço de mão de obra antes de salvar.",
        );
      }
      const values = {
        clientId: args.clientId,
        vehicleId: args.vehicleId,
        serviceDate: args.serviceDate,
        status: args.status,
        laborCents: args.laborItems.reduce((s, it) => s + it.unitPriceCents, 0),
        partsDiscountBp: args.partsDiscountBp,
        totalDiscountBp: args.totalDiscountBp,
        notes: args.notes,
        updatedAt: new Date(),
      };
      let orderId = args.id;
      if (orderId) {
        await db
          .update(schema.orders)
          .set(values)
          .where(eq(schema.orders.id, orderId));
      } else {
        const nums = await db
          .select({ n: schema.orders.number })
          .from(schema.orders);
        const nextNumber = nums.reduce((m, r) => Math.max(m, r.n), 0) + 1;
        const inserted = await db
          .insert(schema.orders)
          .values({ ...values, number: nextNumber })
          .returning({ id: schema.orders.id });
        const row = inserted[0];
        if (!row) throw new Error("Não foi possível salvar a ordem.");
        orderId = row.id;
      }
      await replaceItems(db, orderId, args.items);
      await replaceLaborItems(db, orderId, args.laborItems);
      ctx.invalidateQueries();
      return { id: orderId };
    },
  }),

  setOrderStatus: defineAction({
    description: "Muda o status de uma ordem (aberta, concluída ou cancelada).",
    request: z.object({
      session: sessionField,
      id: z.number().int().positive(),
      status: orderStatus,
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requirePermission(
        db,
        args.session,
        args.status === "cancelada" ? "cancelOrder" : "editOrder",
      );
      await db
        .update(schema.orders)
        .set({ status: args.status, updatedAt: new Date() })
        .where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  deleteOrder: defineAction({
    description: "Exclui uma ordem de serviço e suas peças.",
    request: z.object({ session: sessionField, id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "deleteOrder");
      await db
        .delete(schema.orderItems)
        .where(eq(schema.orderItems.orderId, args.id));
      await db
        .delete(schema.orderLaborItems)
        .where(eq(schema.orderLaborItems.orderId, args.id));
      await db.delete(schema.orders).where(eq(schema.orders.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  restoreOrder: defineAction({
    description:
      "Desfaz a exclusão de uma ordem: restaura a ordem com o mesmo número, peças e serviços de mão de obra de antes.",
    request: z.object({
      session: sessionField,
      order: z.object({
        id: z.number().int().positive(),
        number: z.number().int().min(0),
        clientId: z.number().int().positive(),
        vehicleId: z.number().int().positive().nullable().default(null),
        serviceDate: dateStr,
        status: orderStatus,
        partsDiscountBp: discountBp,
        totalDiscountBp: discountBp,
        notes: z.string().trim().max(1000).default(""),
      }),
      items: z.array(itemInput).max(100).default([]),
      laborItems: z.array(laborInput).max(100).default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requirePermission(db, args.session, "deleteOrder");
      const existing = await db
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, args.order.id));
      if (existing.length > 0) {
        throw new Error("Esta ordem já foi restaurada.");
      }
      const owner = await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.id, args.order.clientId));
      if (owner.length === 0) {
        throw new Error("O cliente desta ordem não existe mais.");
      }
      let vehicleId = args.order.vehicleId;
      if (vehicleId != null) {
        const veh = await db
          .select()
          .from(schema.vehicles)
          .where(eq(schema.vehicles.id, vehicleId));
        if (veh.length === 0) vehicleId = null;
      }
      await db.insert(schema.orders).values({
        id: args.order.id,
        number: args.order.number,
        clientId: args.order.clientId,
        vehicleId,
        serviceDate: args.order.serviceDate,
        status: args.order.status,
        laborCents: args.laborItems.reduce((s, it) => s + it.unitPriceCents, 0),
        partsDiscountBp: args.order.partsDiscountBp,
        totalDiscountBp: args.order.totalDiscountBp,
        notes: args.order.notes,
      });
      await replaceItems(db, args.order.id, args.items);
      await replaceLaborItems(db, args.order.id, args.laborItems);
      ctx.invalidateQueries();
      return { id: args.order.id };
    },
  }),

  // ---------- resumo e relatórios ----------

  getSummary: defineAction({
    description:
      "Resumo da tela inicial: totais da semana e do mês e as ordens em aberto.",
    request: z.object({ session: sessionField, today: dateStr }),
    response: z.object({
      weekTotalCents: z.number(),
      weekLaborCents: z.number(),
      weekItemsCents: z.number(),
      weekCount: z.number(),
      monthTotalCents: z.number(),
      monthLaborCents: z.number(),
      monthItemsCents: z.number(),
      monthCount: z.number(),
      clientCount: z.number(),
      openOrders: z.array(orderOut),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      const week = periodRange("semana", args.today);
      const month = periodRange("mes", args.today);
      const all = await db.select().from(schema.orders);
      const totals = await itemsTotals(
        db,
        all.map((o) => o.id),
      );
      // Valores finais, já com os descontos das peças e do total.
      const moneyOf = (o: OrderRow) =>
        orderMoney(o, totals.get(o.id)?.cents ?? 0);
      const inRange = (o: OrderRow, s: string, e: string) =>
        o.status !== "cancelada" && o.serviceDate >= s && o.serviceDate <= e;
      const weekRows = all.filter((o) => inRange(o, week.start, week.end));
      const monthRows = all.filter((o) => inRange(o, month.start, month.end));
      const clients = await db.select().from(schema.clients);
      const open = all
        .filter((o) => o.status === "aberta")
        .sort((a, b) =>
          a.serviceDate === b.serviceDate
            ? b.id - a.id
            : a.serviceDate < b.serviceDate
              ? 1
              : -1,
        )
        .slice(0, 10);
      return {
        weekTotalCents: weekRows.reduce((s, o) => s + moneyOf(o).totalCents, 0),
        weekLaborCents: weekRows.reduce(
          (s, o) => s + moneyOf(o).reportLaborCents,
          0,
        ),
        weekItemsCents: weekRows.reduce(
          (s, o) => s + moneyOf(o).reportItemsCents,
          0,
        ),
        weekCount: weekRows.length,
        monthTotalCents: monthRows.reduce(
          (s, o) => s + moneyOf(o).totalCents,
          0,
        ),
        monthLaborCents: monthRows.reduce(
          (s, o) => s + moneyOf(o).reportLaborCents,
          0,
        ),
        monthItemsCents: monthRows.reduce(
          (s, o) => s + moneyOf(o).reportItemsCents,
          0,
        ),
        monthCount: monthRows.length,
        clientCount: clients.length,
        openOrders: await toOrderOut(db, open),
      };
    },
  }),

  getReport: defineAction({
    description:
      "Relatório da semana, do mês ou de um período personalizado (data inicial e final, até 366 dias): totais, peças x mão de obra, gráfico por dia, por cliente e ordens do período. No período personalizado, a comparação é com o período anterior de mesmo tamanho.",
    request: z.object({
      session: sessionField,
      period: z.enum(["semana", "mes", "personalizado"]),
      today: dateStr,
      start: dateStr.optional(),
      end: dateStr.optional(),
    }),
    response: z.object({
      start: z.string(),
      end: z.string(),
      totalCents: z.number(),
      itemsCents: z.number(),
      laborCents: z.number(),
      orderCount: z.number(),
      doneCount: z.number(),
      openCount: z.number(),
      prevTotalCents: z.number(),
      prevLaborCents: z.number(),
      daily: z.array(z.object({ date: z.string(), totalCents: z.number() })),
      byClient: z.array(
        z.object({
          clientId: z.number(),
          clientName: z.string(),
          totalCents: z.number(),
          orderCount: z.number(),
        }),
      ),
      orders: z.array(orderOut),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(db, args.session);
      let range: { start: string; end: string; prevStart: string; prevEnd: string };
      if (args.period === "personalizado") {
        if (!args.start || !args.end) {
          throw new Error(
            "Escolha a data inicial e a data final do período personalizado.",
          );
        }
        if (args.start > args.end) {
          throw new Error(
            "A data inicial precisa ser antes (ou igual) da data final.",
          );
        }
        const startD = parseDay(args.start);
        const endD = parseDay(args.end);
        const days =
          Math.round((endD.getTime() - startD.getTime()) / 86_400_000) + 1;
        if (days > 366) {
          throw new Error(
            "O período personalizado pode ter no máximo 366 dias. Escolha um intervalo menor.",
          );
        }
        const prevEnd = new Date(startD);
        prevEnd.setUTCDate(startD.getUTCDate() - 1);
        const prevStart = new Date(prevEnd);
        prevStart.setUTCDate(prevEnd.getUTCDate() - (days - 1));
        range = {
          start: args.start,
          end: args.end,
          prevStart: fmtDay(prevStart),
          prevEnd: fmtDay(prevEnd),
        };
      } else {
        range = periodRange(args.period, args.today);
      }
      const all = await db
        .select()
        .from(schema.orders)
        .orderBy(desc(schema.orders.serviceDate), desc(schema.orders.id));
      const totals = await itemsTotals(
        db,
        all.map((o) => o.id),
      );
      // Valores finais, já com os descontos das peças e do total.
      const moneyOf = (o: OrderRow) =>
        orderMoney(o, totals.get(o.id)?.cents ?? 0);
      const totalOf = (o: OrderRow) => moneyOf(o).totalCents;
      const inCur = all.filter(
        (o) =>
          o.status !== "cancelada" &&
          o.serviceDate >= range.start &&
          o.serviceDate <= range.end,
      );
      const prev = all.filter(
        (o) =>
          o.status !== "cancelada" &&
          o.serviceDate >= range.prevStart &&
          o.serviceDate <= range.prevEnd,
      );
      const byDay = new Map<string, number>();
      const cursor = parseDay(range.start);
      const last = parseDay(range.end);
      while (cursor <= last) {
        byDay.set(fmtDay(cursor), 0);
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      for (const o of inCur)
        byDay.set(o.serviceDate, (byDay.get(o.serviceDate) ?? 0) + totalOf(o));

      const clientRows = await db.select().from(schema.clients);
      const clientName = new Map(clientRows.map((c) => [c.id, c.name]));
      const byClientMap = new Map<
        number,
        { totalCents: number; orderCount: number }
      >();
      for (const o of inCur) {
        const cur = byClientMap.get(o.clientId) ?? { totalCents: 0, orderCount: 0 };
        cur.totalCents += totalOf(o);
        cur.orderCount += 1;
        byClientMap.set(o.clientId, cur);
      }
      const byClient = [...byClientMap.entries()]
        .map(([clientId, v]) => ({
          clientId,
          clientName: clientName.get(clientId) ?? "Cliente removido",
          totalCents: v.totalCents,
          orderCount: v.orderCount,
        }))
        .sort((a, b) => b.totalCents - a.totalCents);

      return {
        start: range.start,
        end: range.end,
        totalCents: inCur.reduce((s, o) => s + totalOf(o), 0),
        itemsCents: inCur.reduce((s, o) => s + moneyOf(o).reportItemsCents, 0),
        laborCents: inCur.reduce((s, o) => s + moneyOf(o).reportLaborCents, 0),
        orderCount: inCur.length,
        doneCount: inCur.filter((o) => o.status === "concluida").length,
        openCount: inCur.filter((o) => o.status === "aberta").length,
        prevTotalCents: prev.reduce((s, o) => s + totalOf(o), 0),
        prevLaborCents: prev.reduce(
          (s, o) => s + moneyOf(o).reportLaborCents,
          0,
        ),
        daily: [...byDay.entries()].map(([date, totalCents]) => ({
          date,
          totalCents,
        })),
        byClient,
        orders: await toOrderOut(db, inCur),
      };
    },
  }),

  // ---------- exportação e backup ----------

  exportBackup: defineAction({
    description:
      "Exporta uma cópia completa dos dados da oficina (configurações, clientes, veículos, ordens com peças e mão de obra, e usuários com papel e permissões — SEM senhas nem hashes) para baixar como arquivo JSON de backup. Só administradores. O download fica registrado na lista de backups.",
    request: z.object({ session: sessionField }),
    response: z.object({ backupJson: z.string(), exportedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      const { backupJson, exportedAt } = await buildBackupJson(db);
      await recordBackupEvent(db, {
        kind: "download",
        origin: "manual",
        status: "ok",
        fileName: backupFileName(exportedAt, false),
      });
      ctx.invalidateQueries();
      return { backupJson, exportedAt };
    },
  }),

  backupToDriveNow: defineAction({
    description:
      "Envia agora uma cópia completa dos dados (o mesmo JSON do backup) pro Google Drive conectado, na pasta \"PK Garagem - Backups\" (criada se não existir), e registra o envio na lista de backups como manual. Só administradores.",
    request: z.object({ session: sessionField }),
    response: z.object({
      fileName: z.string(),
      webViewLink: z.string().nullable(),
    }),
    privileged: [Privileged.uploadBackupToDrive],
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      const res = await sendBackupToDrive(ctx, db, "manual");
      ctx.invalidateQueries();
      return res;
    },
  }),

  getBackupState: defineAction({
    description:
      "Lê o estado da aba Backups: se o Google Drive está conectado, a configuração do backup automático (ligado/desligado e frequência) e a lista dos backups já feitos, mais recentes primeiro. Só administradores.",
    request: z.object({ session: sessionField }),
    response: z.object({
      driveConnected: z.boolean(),
      autoEnabled: z.boolean(),
      frequency: z.enum(["daily", "weekly"]),
      events: z.array(backupEventOut),
    }),
    privileged: [Privileged.driveStatus],
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      const cfg = await ensureBackupSettings(db);
      let driveConnected = false;
      try {
        const st = await ctx.executePrivileged(Privileged.driveStatus, {});
        driveConnected = st.connected;
      } catch {
        driveConnected = false;
      }
      const rows = await db
        .select()
        .from(schema.backupEvents)
        .orderBy(desc(schema.backupEvents.id))
        .limit(100);
      return {
        driveConnected,
        autoEnabled: cfg.autoEnabled === 1,
        frequency: cfg.frequency,
        events: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          origin: r.origin,
          status: r.status,
          fileName: r.fileName,
          driveLink: r.driveLink,
          detail: r.detail,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  setAutoBackup: defineAction({
    description:
      "Liga ou desliga o backup automático pro Google Drive e define a frequência (todo dia ou toda semana). O envio em si é feito pela ação agendada runScheduledDriveBackup, que respeita esta configuração. Só administradores.",
    request: z.object({
      session: sessionField,
      enabled: z.boolean(),
      frequency: z.enum(["daily", "weekly"]),
    }),
    response: z.object({
      autoEnabled: z.boolean(),
      frequency: z.enum(["daily", "weekly"]),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      await ensureBackupSettings(db);
      await db
        .update(schema.backupSettings)
        .set({
          autoEnabled: args.enabled ? 1 : 0,
          frequency: args.frequency,
          updatedAt: new Date(),
        })
        .where(eq(schema.backupSettings.id, 1));
      ctx.invalidateQueries();
      return { autoEnabled: args.enabled, frequency: args.frequency };
    },
  }),

  runScheduledDriveBackup: defineAction({
    description:
      "Envio automático agendado do backup pro Google Drive (pasta \"PK Garagem - Backups\"). Roda todo dia pelo agendamento do sistema e respeita a configuração da aba Backups: desligado não faz nada; frequência semanal só envia na segunda-feira (horário de Russas). Não devolve o conteúdo do backup pra quem chama — só diz se enviou.",
    request: z.object({}),
    response: z.object({ ran: z.boolean(), ok: z.boolean() }),
    privileged: [Privileged.uploadBackupToDrive],
    async handler(ctx): Promise<{ ran: boolean; ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const cfg = await ensureBackupSettings(db);
      if (cfg.autoEnabled !== 1) return { ran: false, ok: true };
      if (cfg.frequency === "weekly") {
        const weekday = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Sao_Paulo",
          weekday: "short",
        }).format(new Date());
        if (weekday !== "Mon") return { ran: false, ok: true };
      }
      try {
        await sendBackupToDrive(ctx, db, "automatico");
        ctx.invalidateQueries();
        return { ran: true, ok: true };
      } catch {
        // A falha já ficou registrada na lista de backups (status "erro")
        // por sendBackupToDrive; a ação responde sem erro pra não
        // travar o agendamento.
        return { ran: true, ok: false };
      }
    },
  }),

  importBackup: defineAction({
    description:
      "Restaura um backup exportado deste sistema: reinsere com os mesmos ids e números o que estiver faltando (clientes, veículos e ordens com peças e mão de obra) sem apagar nem sobrescrever nada do que já existe. Usuários e senhas NÃO são restaurados (o backup não guarda senhas). Só administradores.",
    request: z.object({
      session: sessionField,
      backupJson: z.string().min(2).max(20_000_000),
    }),
    response: z.object({
      clientsRestored: z.number(),
      vehiclesRestored: z.number(),
      ordersRestored: z.number(),
      skippedExisting: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(db, args.session);
      let raw: unknown;
      try {
        raw = JSON.parse(args.backupJson);
      } catch {
        throw new Error(
          "O arquivo não é um backup válido (não deu pra ler o JSON). Confira se é o arquivo exportado pelo sistema.",
        );
      }
      const parsed = backupSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(
          "O arquivo não é um backup válido deste sistema. Confira se é o arquivo exportado pelo sistema.",
        );
      }
      const data = parsed.data;

      const existingClients = new Set(
        (await db.select({ id: schema.clients.id }).from(schema.clients)).map(
          (r) => r.id,
        ),
      );
      const existingVehicles = new Set(
        (
          await db.select({ id: schema.vehicles.id }).from(schema.vehicles)
        ).map((r) => r.id),
      );
      const existingOrders = new Set(
        (await db.select({ id: schema.orders.id }).from(schema.orders)).map(
          (r) => r.id,
        ),
      );

      let clientsRestored = 0;
      let vehiclesRestored = 0;
      let ordersRestored = 0;
      let skippedExisting = 0;

      const clientStmts: BatchItem<"sqlite">[] = [];
      for (const c of data.clients) {
        if (existingClients.has(c.id)) {
          skippedExisting += 1;
          continue;
        }
        existingClients.add(c.id);
        clientsRestored += 1;
        clientStmts.push(
          db.insert(schema.clients).values({
            id: c.id,
            name: c.name,
            phone: c.phone,
            address: c.address,
            notes: c.notes,
          }),
        );
      }
      const [cf, ...crest] = clientStmts;
      if (cf) await db.batch([cf, ...crest]);

      const vehicleStmts: BatchItem<"sqlite">[] = [];
      for (const v of data.vehicles) {
        if (existingVehicles.has(v.id)) {
          skippedExisting += 1;
          continue;
        }
        if (!existingClients.has(v.clientId)) continue;
        existingVehicles.add(v.id);
        vehiclesRestored += 1;
        vehicleStmts.push(
          db.insert(schema.vehicles).values({
            id: v.id,
            clientId: v.clientId,
            description: v.description,
            plate: v.plate,
            year: v.year,
            notes: v.notes,
          }),
        );
      }
      const [vf, ...vrest] = vehicleStmts;
      if (vf) await db.batch([vf, ...vrest]);

      for (const o of data.orders) {
        if (existingOrders.has(o.id)) {
          skippedExisting += 1;
          continue;
        }
        if (!existingClients.has(o.clientId)) continue;
        const vehicleId =
          o.vehicleId != null && existingVehicles.has(o.vehicleId)
            ? o.vehicleId
            : null;
        await db.insert(schema.orders).values({
          id: o.id,
          number: o.number,
          clientId: o.clientId,
          vehicleId,
          serviceDate: o.serviceDate,
          status: o.status,
          laborCents: o.laborItems.reduce((s, it) => s + it.unitPriceCents, 0),
          partsDiscountBp: o.partsDiscountBp,
          totalDiscountBp: o.totalDiscountBp,
          notes: o.notes,
        });
        await replaceItems(db, o.id, o.items);
        await replaceLaborItems(db, o.id, o.laborItems);
        existingOrders.add(o.id);
        ordersRestored += 1;
      }

      ctx.invalidateQueries();
      return {
        clientsRestored,
        vehiclesRestored,
        ordersRestored,
        skippedExisting,
      };
    },
  }),
} satisfies ActionsModule;
