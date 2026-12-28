import { test, after } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { BillingoApiError, BillingoClient } from "../src/billingo-client.js";
import { registerProductTools } from "../src/tools/products.js";

// create_product and update_product against a Billingo that answers as the real one was measured: a product takes
// exactly one of net_unit_price and gross_unit_price, anything else is a 422. Fake fetch, made-up data.

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => { throw new Error("the real network is not used in tests"); }) as typeof fetch;
after(() => { globalThis.fetch = originalFetch; });

type Fields = Record<string, unknown>;
type Tool = { description: string; schema: z.ZodObject<z.ZodRawShape>; handler: (args: Fields) => Promise<unknown> };

const PRODUCT: Fields = {
  id: 7, name: "Kitalált termék", comment: "belső megjegyzés", currency: "EUR", vat: "27%", net_unit_price: 7.87, gross_unit_price: 10,
  unit: "db", general_ledger_number: "911", general_ledger_taxcode: "teszt-kod", entitlement: "AAM", ean: "0000000000000", sku: "TESZT-1",
  is_manage: false, purchase_price: 0, is_generate_erase_code: false, connect_product_id: 9, apply_discount: true, apply_quantity: false,
  is_connect_product: true, is_deposit_fee: false,
};
const { id: _id, net_unit_price: _net, gross_unit_price: _gross, ...KEPT } = PRODUCT;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function rig(read: () => Response = () => json(PRODUCT)) {
  const calls: string[] = [];
  const sent: Fields[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    calls.push(`${init?.method} ${String(input).replace("https://api.billingo.hu/v3", "")}`);
    if (init?.method === "GET") return read();
    const body = JSON.parse(String(init!.body)) as Fields;
    sent.push(body);
    return Number("net_unit_price" in body) + Number("gross_unit_price" in body) === 1 ? json({ id: 7, ...body }) : json({ message: "Validation Failed" }, 422);
  }) as typeof fetch;
  const tools = new Map<string, Tool>();
  const server = {
    registerTool: (name: string, config: { description: string; inputSchema: Tool["schema"] }, handler: Tool["handler"]) => {
      tools.set(name, { description: config.description, schema: config.inputSchema, handler });
    },
    server: { getClientCapabilities: () => undefined },
  };
  registerProductTools(server as never, new BillingoClient("test-key", fetchImpl));
  /** As a client calls it: the input goes through the schema first. */
  const call = async (name: string, args: Fields) => tools.get(name)!.handler(tools.get(name)!.schema.parse(args));
  return { calls, sent, call, tools };
}

/** The body that leaves update_product for these arguments. */
async function updated(args: Fields, product: Fields = PRODUCT): Promise<Fields> {
  const { call, calls, sent } = rig(() => json(product));
  await call("update_product", { product_id: 7, ...args });
  assert.deepEqual(calls, ["GET /products/7", "PUT /products/7"]);
  return sent[0];
}

test("create_product sends the price in the one field the API takes", async () => {
  const made = { name: "Új", currency: "HUF", vat: "27%", unit: "db" };
  for (const [given, price] of [
    [{ unit_price: 1000, unit_price_type: "net" }, { net_unit_price: 1000 }],
    [{ unit_price: 1000, unit_price_type: "gross" }, { gross_unit_price: 1000 }],
    [{ unit_price: 0 }, { net_unit_price: 0 }],
  ]) {
    const { call, calls, sent } = rig();
    await call("create_product", { name: "Új", ...given });
    assert.deepEqual([calls, sent], [["POST /products"], [{ ...made, ...price }]]);
  }
});

test("update_product sends a new price alone, and every other field as it was read", async () => {
  assert.deepEqual(await updated({ unit_price: 20, unit_price_type: "net" }), { ...KEPT, net_unit_price: 20 });
  assert.deepEqual(await updated({ unit_price: 20, unit_price_type: "gross" }), { ...KEPT, gross_unit_price: 20 });
  assert.deepEqual(await updated({ unit_price: 0 }), { ...KEPT, net_unit_price: 0 });
  assert.deepEqual(await updated({ unit_price: 20, vat: "5%" }), { ...KEPT, vat: "5%", net_unit_price: 20 });
});

test("without a new price the gross goes back, because a rounded net would lose it", async () => {
  assert.deepEqual(await updated({ name: "Új név" }), { ...KEPT, name: "Új név", gross_unit_price: 10 });
  assert.deepEqual(await updated({ vat: "27%" }), { ...KEPT, gross_unit_price: 10 });
  assert.deepEqual(await updated({ comment: "" }, { ...PRODUCT, net_unit_price: 0, gross_unit_price: 0 }), { ...KEPT, comment: "", gross_unit_price: 0 });
});

test("a new VAT rate keeps the net, and so does a product without a gross", async () => {
  assert.deepEqual(await updated({ vat: "5%" }), { ...KEPT, vat: "5%", net_unit_price: 7.87 });
  assert.deepEqual(await updated({ name: "Új név" }, { ...PRODUCT, gross_unit_price: null }), { ...KEPT, name: "Új név", net_unit_price: 7.87 });
});

test("an empty old field, the id and a field the API does not list are not sent back", async () => {
  const product = { id: 7, name: "T", currency: "HUF", vat: "27%", unit: "db", comment: "", sku: null, gross_unit_price: 1270, something_new: "x" };
  assert.deepEqual(await updated({ entitlement: "" }, product), { name: "T", currency: "HUF", vat: "27%", unit: "db", entitlement: "", gross_unit_price: 1270 });
});

test("gross without a price is refused, and nothing is written", async () => {
  const { call, sent } = rig();
  await assert.rejects(call("update_product", { product_id: 7, unit_price_type: "gross" }), /unit_price is kell/);
  assert.deepEqual(sent, []);
});

test("a field the tools do not know is refused, not dropped: a price given by the API's own name would be lost", async () => {
  for (const field of ["net_unit_price", "gross_unit_price", "sku"]) {
    const { call, calls } = rig();
    // The message names the field: that is what the caller corrects the call from.
    await assert.rejects(call("create_product", { name: "Új", unit_price: 10, [field]: 20 }), new RegExp(`nrecognized.*${field}`));
    await assert.rejects(call("update_product", { product_id: 7, [field]: 20 }), new RegExp(`nrecognized.*${field}`));
    assert.deepEqual(calls, []);
  }
});

test("a product that cannot be read or has no price is not written, and an error of Billingo's own gets through", async () => {
  const reads: [string, () => Response, number?][] = [
    ["refused", () => json({ error: "x" }, 404), 404],
    ["a failure that looks like a product", () => json(PRODUCT, 500), 500],
    ["a list", () => json([PRODUCT])],
    ["nothing", () => json(null)],
    ["another product", () => json({ ...PRODUCT, id: 8 })],
    ["no price", () => json({ id: 7, ...KEPT })],
  ];
  for (const [what, read, status] of reads) {
    const { call, sent } = rig(read);
    await assert.rejects(call("update_product", { product_id: 7, name: "Új" }), (e: unknown) => (e instanceof BillingoApiError ? e.status : undefined) === status, what);
    assert.deepEqual(sent, [], what);
  }
});

test("the description says what update_product does with what is not given", () => {
  const { description } = rig().tools.get("update_product")!;
  for (const part of ["Elég azt megadni, ami változik", "a nettó ár marad", "üres értékkel"]) assert.ok(description.includes(part), part);
});
