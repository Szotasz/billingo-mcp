import { test, after } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { BillingoClient } from "../src/billingo-client.js";
import { ConfirmationStore } from "../src/confirm.js";
import {
  registerSpendingTools, spendingListQuery, spendingSaveShape, SPENDING_CATEGORIES, SPENDING_DATE_TYPES, SPENDING_PAYMENT_STATUSES,
} from "../src/tools/spending.js";

// The spending tools against the Billingo API v3 definition (OpenAPI 3.0.14): the paths are /spendings and
// /spendings/{id}, and GET /spendings takes start_date, end_date, spending_date and categories.
// Everything runs on a fake fetch; the real API is never reached.

const realFetchCalls: string[] = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: unknown) => {
  realFetchCalls.push(String(input));
  throw new Error("the real network is not used in tests");
}) as typeof fetch;
after(() => {
  globalThis.fetch = originalFetch;
  assert.deepEqual(realFetchCalls, [], "no test reached the real network");
});

interface Call { method: string; path: string; query: Record<string, string> }
type Handler = (args: Record<string, unknown>) => Promise<unknown>;

/** The tools on a stand-in server that keeps each handler and input shape, over a client with a recording fetch. */
function rig() {
  const calls: Call[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.host !== "api.billingo.hu") throw new Error(`unexpected host ${url.host}`);
    calls.push({ method: init?.method ?? "GET", path: url.pathname.replace(/^\/v3/, ""), query: Object.fromEntries(url.searchParams) });
    return new Response(JSON.stringify({ name: "Teszt költség" }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const handlers = new Map<string, Handler>();
  const shapes = new Map<string, Record<string, z.ZodTypeAny>>();
  const server = {
    registerTool: (name: string, config: { inputSchema: z.ZodObject<Record<string, z.ZodTypeAny>> }, handler: Handler) => {
      handlers.set(name, handler);
      shapes.set(name, config.inputSchema.shape);
    },
  };
  registerSpendingTools(server as never, new BillingoClient("test-key", fetchImpl), new ConfirmationStore());
  return { calls, handlers, shapes };
}

test("every spending tool calls /spendings, never /spending", async () => {
  const { calls, handlers } = rig();
  await handlers.get("list_spending")!({ page: 1, per_page: 25 });
  await handlers.get("get_spending")!({ spending_id: 7 });
  await handlers.get("create_spending")!({ comment: "x" });
  await handlers.get("update_spending")!({ spending_id: 7, comment: "y" });
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), ["GET /spendings", "GET /spendings/7", "POST /spendings", "PUT /spendings/7"]);
});

test("delete_spending reads and deletes on /spendings/{id}", async () => {
  // The confirmation step is covered in confirm.test.ts; here only the paths in the source of the delete tool.
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/tools/spending.ts", import.meta.url), "utf8");
  assert.ok(src.includes("namedLine(client, \"Költség\", `/spendings/${spending_id}`, spending_id)"));
  assert.ok(src.includes("await client.delete(`/spendings/${spending_id}`);"));
  assert.equal(src.match(/["`]\/spending[/"`$]/g), null, "no singular path is left");
  assert.equal(src.match(/["`]\/spendings/g)?.length, 6);
});

test("the date range goes out as start_date and end_date, with the date it applies to", async () => {
  const { calls, handlers } = rig();
  await handlers.get("list_spending")!({ page: 2, per_page: 50, spending_date_from: "2026-01-01", spending_date_to: "2026-01-31", q: "áram" });
  assert.deepEqual(calls[0].query, { page: "2", per_page: "50", q: "áram", start_date: "2026-01-01", end_date: "2026-01-31", spending_date: "fulfillment_date" });
});

test("spendingListQuery: the mapping, case by case", () => {
  // The tool's own names never reach the API.
  const q = spendingListQuery({ spending_date_from: "2026-01-01", spending_date_to: "2026-01-31", category: "overheads" });
  assert.deepEqual(q, { start_date: "2026-01-01", end_date: "2026-01-31", spending_date: "fulfillment_date", categories: "overheads" });
  // The chosen date type is kept.
  assert.equal(spendingListQuery({ spending_date_from: "2026-01-01", spending_date: "invoice_date" }).spending_date, "invoice_date");
  // One end of the range is enough for the default date type.
  assert.deepEqual(spendingListQuery({ spending_date_to: "2026-01-31" }), { end_date: "2026-01-31", spending_date: "fulfillment_date" });
  // No range: no date type is invented, and the rest passes through unchanged.
  assert.deepEqual(spendingListQuery({ page: 1, per_page: 25, payment_status: "unpaid" }), { page: 1, per_page: 25, payment_status: "unpaid" });
  assert.deepEqual(spendingListQuery({ spending_date: "due_date" }), { spending_date: "due_date" });
});

test("list_spending takes the API's own values for the date type, the payment status and the category", () => {
  const shape = rig().shapes.get("list_spending")!;
  assert.deepEqual([...SPENDING_DATE_TYPES], ["fulfillment_date", "due_date", "invoice_date"]);
  assert.deepEqual([...SPENDING_PAYMENT_STATUSES], ["all", "paid", "unpaid"]);
  assert.deepEqual([...SPENDING_CATEGORIES], ["advertisement", "development", "other", "overheads", "service", "stock", "tangible_assets"]);
  for (const v of SPENDING_DATE_TYPES) assert.ok(shape.spending_date.safeParse(v).success, v);
  assert.ok(!shape.spending_date.safeParse("spending_date").success);
  for (const v of SPENDING_PAYMENT_STATUSES) assert.ok(shape.payment_status.safeParse(v).success, v);
  for (const v of ["outstanding", "expired"]) assert.ok(!shape.payment_status.safeParse(v).success, v);
  for (const v of SPENDING_CATEGORIES) assert.ok(shape.category.safeParse(v).success, v);
  assert.ok(!shape.category.safeParse("rezsi").success);
  // Every filter stays optional.
  for (const k of ["spending_date_from", "spending_date_to", "spending_date", "payment_status", "category", "q"]) {
    assert.ok(shape[k].safeParse(undefined).success, k);
  }
});

// components.schemas.SpendingSave, 3.0.14: the fifteen properties in the definition's order, and its required list.
const SAVE_FIELDS = ["currency", "conversion_rate", "total_gross", "total_gross_huf", "total_vat_amount", "total_vat_amount_huf", "fulfillment_date", "paid_at", "category", "comment", "invoice_number", "invoice_date", "due_date", "payment_method", "partner_id"];
const SAVE_REQUIRED = ["currency", "total_gross", "total_gross_huf", "total_vat_amount", "total_vat_amount_huf", "fulfillment_date", "category", "payment_method"];
const SAVE_OK = { currency: "EUR", total_gross: 127, total_gross_huf: 50800, total_vat_amount: 27, total_vat_amount_huf: 10800, fulfillment_date: "2026-01-15", category: "overheads", payment_method: "wire_transfer" };

test("create_spending and update_spending take the API's SpendingSave fields, nothing else", () => {
  const { shapes } = rig();
  assert.deepEqual(Object.keys(spendingSaveShape), SAVE_FIELDS);
  assert.deepEqual(Object.keys(shapes.get("create_spending")!), SAVE_FIELDS);
  assert.deepEqual(Object.keys(shapes.get("update_spending")!), ["spending_id", ...SAVE_FIELDS]);
  for (const name of ["create_spending", "update_spending"]) {
    assert.ok(!("items" in shapes.get(name)!), `${name}: no line items`);
    assert.ok(!("spending_date" in shapes.get(name)!), `${name}: no spending_date`);
  }
});

test("the required fields are the definition's, on create and on update (a full record, not a patch)", () => {
  const { shapes } = rig();
  const create = z.object(shapes.get("create_spending")!);
  const update = z.object(shapes.get("update_spending")!);
  assert.ok(create.safeParse(SAVE_OK).success);
  assert.ok(update.safeParse({ spending_id: 7, ...SAVE_OK }).success);
  for (const field of SAVE_REQUIRED) {
    if (field === "currency") continue; // defaults to HUF, so it is always sent
    const { [field]: _dropped, ...rest } = SAVE_OK as Record<string, unknown>;
    assert.ok(!create.safeParse(rest).success, `create without ${field}`);
    assert.ok(!update.safeParse({ spending_id: 7, ...rest }).success, `update without ${field}`);
  }
  assert.equal(create.parse({ ...SAVE_OK, currency: undefined }).currency, "HUF");
  for (const field of SAVE_FIELDS.filter((f) => !SAVE_REQUIRED.includes(f))) {
    assert.ok(shapes.get("create_spending")![field].safeParse(undefined).success, `${field} is optional`);
  }
  assert.ok(!create.safeParse({ ...SAVE_OK, category: "rezsi" }).success);
  assert.ok(!create.safeParse({ ...SAVE_OK, payment_method: "artutalas" }).success);
});

test("the body that leaves is the record as given: POST for create, PUT without the id for update", async () => {
  const bodies: Array<{ method: string; path: string; body: unknown }> = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    bodies.push({ method: init?.method ?? "GET", path: new URL(String(input)).pathname.replace(/^\/v3/, ""), body: JSON.parse(String(init?.body)) });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const handlers = new Map<string, Handler>();
  const server = { registerTool: (name: string, _c: unknown, handler: Handler) => { handlers.set(name, handler); } };
  registerSpendingTools(server as never, new BillingoClient("test-key", fetchImpl), new ConfirmationStore());
  await handlers.get("create_spending")!({ ...SAVE_OK });
  await handlers.get("update_spending")!({ spending_id: 7, ...SAVE_OK });
  assert.deepEqual(bodies, [
    { method: "POST", path: "/spendings", body: SAVE_OK },
    { method: "PUT", path: "/spendings/7", body: SAVE_OK },
  ]);
});
