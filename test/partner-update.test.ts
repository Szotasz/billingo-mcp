import { test, after } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { BillingoApiError, BillingoClient } from "../src/billingo-client.js";
import { registerPartnerTools } from "../src/tools/partners.js";
import { registerUtilTools } from "../src/tools/utils.js";

// update_partner against a Billingo that does what the real one does: PUT /partners/{id} replaces the whole partner,
// and a field that is left out is gone. Everything runs on a fake fetch, and all data is made up.

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => { throw new Error("the real network is not used in tests"); }) as typeof fetch;
after(() => { globalThis.fetch = originalFetch; });

type Fields = Record<string, unknown>;
type Tool = { schema: z.ZodObject<z.ZodRawShape>; handler: (args: Fields) => Promise<unknown> };

const PARTNER: Fields = {
  id: 7, name: "Kitalált Próba Kft.", address: { country_code: "AT", post_code: "1111", city: "Régifalva", address: "Régi utca 1" },
  emails: ["regi@proba.test"], taxcode: "", iban: "HU00", swift: "PROBHUHB", account_number: "11111111-22222222", phone: "+3610000000",
  general_ledger_number: "311", tax_type: "NO_TAX_NUMBER", custom_billing_settings: { payment_method: "wire_transfer", due_days: 8, discount: null },
  group_member_tax_number: "11111111-5-42", giro_settings: { giro_default_settings: true }, partner_shipping: { match: false, name: "Raktár" },
  internal_comment: "csak telefonon", partner_show_type: "SHOW_NAME",
};
/** What goes back when nothing is given: everything but the id and the parts that are empty. */
const KEPT: Fields = {
  name: "Kitalált Próba Kft.", address: PARTNER.address, emails: ["regi@proba.test"], iban: "HU00", swift: "PROBHUHB",
  account_number: "11111111-22222222", phone: "+3610000000", general_ledger_number: "311", tax_type: "NO_TAX_NUMBER",
  custom_billing_settings: { payment_method: "wire_transfer", due_days: 8 }, group_member_tax_number: "11111111-5-42",
  giro_settings: { giro_default_settings: true }, partner_shipping: { match: false, name: "Raktár" },
  internal_comment: "csak telefonon", partner_show_type: "SHOW_NAME",
};

function rig(read: () => Response = () => json(PARTNER)) {
  const calls: string[] = [];
  const puts: Fields[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    calls.push(`${init?.method} ${String(input).replace("https://api.billingo.hu/v3", "")}`);
    if (init?.method !== "PUT") return read();
    puts.push(JSON.parse(String(init.body)));
    return json({ id: 7, ...puts.at(-1) });
  }) as typeof fetch;
  const tools = new Map<string, Tool>();
  const server = {
    registerTool: (name: string, config: { inputSchema: Tool["schema"] }, handler: Tool["handler"]) => { tools.set(name, { schema: config.inputSchema, handler }); },
    server: { getClientCapabilities: () => undefined },
  };
  const client = new BillingoClient("test-key", fetchImpl);
  registerPartnerTools(server as never, client);
  registerUtilTools(server as never, client);
  /** As a client calls it: the input goes through the schema first. */
  const call = (name: string, args: Fields) => tools.get(name)!.handler(tools.get(name)!.schema.parse(args));
  return { calls, puts, call, tools };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** The body that leaves for these arguments. */
async function sent(args: Fields, partner: Fields = PARTNER): Promise<Fields> {
  const { call, puts } = rig(() => json(partner));
  await call("update_partner", { partner_id: 7, ...args });
  assert.equal(puts.length, 1);
  return puts[0];
}

test("update_partner reads the partner, then writes it, and every field that is not given stays", async () => {
  const { call, calls, puts } = rig();
  await call("update_partner", { partner_id: 7, phone: "+3620000000" });
  assert.deepEqual(calls, ["GET /partners/7", "PUT /partners/7"]);
  assert.deepEqual(puts, [{ ...KEPT, phone: "+3620000000" }]);
});

test("the id and a field the API does not list are not sent back", async () => {
  assert.deepEqual(await sent({}, { ...PARTNER, something_new: "x" }), KEPT);
});

test("an address without a country keeps the partner's country", async () => {
  const address = { post_code: "9999", city: "Mintafalva", address: "Képzelet utca 7" };
  assert.deepEqual((await sent({ address })).address, { country_code: "AT", ...address });
  assert.deepEqual((await sent({ address: { ...address, country_code: "DE" } })).address, { country_code: "DE", ...address });
});

test("an empty value clears the field", async () => {
  assert.deepEqual(await sent({ phone: "", emails: [] }), { ...KEPT, phone: "", emails: [] });
});

test("a new tax number drops the old 'has none', and the other way round", async () => {
  const { tax_type: _none, ...rest } = KEPT;
  assert.deepEqual(await sent({ taxcode: "12345678-1-42" }), { ...rest, taxcode: "12345678-1-42" });
  assert.deepEqual(await sent({ taxcode: "12345678-1-42", tax_type: "HAS_TAX_NUMBER" }), { ...rest, taxcode: "12345678-1-42", tax_type: "HAS_TAX_NUMBER" });
  const taxed = { ...PARTNER, taxcode: "12345678-1-42", tax_type: "HAS_TAX_NUMBER" };
  assert.deepEqual(await sent({ tax_type: "NO_TAX_NUMBER" }, taxed), KEPT);
  assert.deepEqual(await sent({ phone: "1" }, taxed), { ...KEPT, phone: "1", taxcode: "12345678-1-42", tax_type: "HAS_TAX_NUMBER" });
});

test("a partner that cannot be read is not written, and an error of Billingo's own gets through", async () => {
  const reads: [string, () => Response, number?][] = [
    ["refused", () => json({ error: "x" }, 404), 404],
    ["a failure that looks like a partner", () => json(PARTNER, 500), 500],
    ["not JSON", () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })],
    ["a list", () => json([PARTNER])],
    ["nothing", () => json(null)],
    ["an empty object", () => json({})],
    ["another partner", () => json({ ...PARTNER, id: 8 })],
  ];
  for (const [what, read, status] of reads) {
    const { call, puts } = rig(read);
    await assert.rejects(call("update_partner", { partner_id: 7, phone: "1" }), (e: unknown) => (e instanceof BillingoApiError ? e.status : undefined) === status, what);
    assert.deepEqual(puts, [], what);
  }
});

test("check_tax_number takes the full number, with or without hyphens, and sends the API's form", async () => {
  for (const given of ["12345678-1-42", "12345678142"]) {
    const { call, calls } = rig();
    await call("check_tax_number", { tax_number: given });
    assert.deepEqual(calls, ["GET /utils/check-tax-number/12345678-1-42"]);
  }
});

test("check_tax_number refuses the first 8 digits and any other short or wrong form, and says what is needed", () => {
  const { schema } = rig().tools.get("check_tax_number")!;
  for (const bad of ["12345678", "123456781", "1234567814", "12345678-1", "12345678-9-42", "12345678-1-423", "HU12345678", "HU12345678-1-42", ""]) {
    const answer = schema.safeParse({ tax_number: bad });
    assert.equal(answer.success, false, bad);
    assert.match(answer.error!.issues[0].message, /11 számjegyű/);
  }
});
