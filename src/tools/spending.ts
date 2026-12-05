import { z } from "zod";
import { paymentMethodSchema } from "./payment-methods.js";
import { McpServer } from "@modelcontextprotocol/server";
import type { BillingoClient } from "../billingo-client.js";
import { ConfirmationStore, confirmationIdSchema, withConfirmation } from "../confirm.js";
import { namedLine } from "../summaries.js";

/** The date a spending's date filter reads (Billingo API v3, components.schemas.DateType). */
export const SPENDING_DATE_TYPES = ["fulfillment_date", "due_date", "invoice_date"] as const;
/** components.schemas.PaymentStatusSpending. */
export const SPENDING_PAYMENT_STATUSES = ["all", "paid", "unpaid"] as const;
/** components.schemas.Category. */
export const SPENDING_CATEGORIES = ["advertisement", "development", "other", "overheads", "service", "stock", "tangible_assets"] as const;

/**
 * list_spending's input as the query of GET /spendings. The API names the range `start_date` / `end_date` and takes
 * the date it applies to in `spending_date`; the category filter is `categories`. A range with no date chosen filters
 * on the fulfillment date, so the filter never depends on an unstated default of the API.
 */
export function spendingListQuery(params: Record<string, unknown>): Record<string, string | number | boolean | undefined> {
  const { spending_date_from, spending_date_to, category, ...rest } = params;
  const query = { ...rest } as Record<string, string | number | boolean | undefined>;
  if (spending_date_from) query.start_date = String(spending_date_from);
  if (spending_date_to) query.end_date = String(spending_date_to);
  if ((spending_date_from || spending_date_to) && !query.spending_date) query.spending_date = "fulfillment_date";
  if (category) query.categories = String(category);
  return query;
}

/**
 * The body of POST /spendings and PUT /spendings/{id} (components.schemas.SpendingSave): a spending is one record with
 * its totals, it has no line items and no `spending_date`. The required fields are the definition's.
 */
export const spendingSaveShape = {
  currency: z.string().default("HUF").describe("Pénznem (pl. HUF, EUR, USD)"),
  conversion_rate: z.number().optional().describe("Árfolyam (HUF esetén 1)"),
  total_gross: z.number().describe("Bruttó végösszeg a költség pénznemében"),
  total_gross_huf: z.number().describe("Bruttó végösszeg forintban (HUF költségnél ugyanaz, mint a total_gross)"),
  total_vat_amount: z.number().describe("ÁFA összege a költség pénznemében"),
  total_vat_amount_huf: z.number().describe("ÁFA összege forintban (HUF költségnél ugyanaz, mint a total_vat_amount)"),
  fulfillment_date: z.string().describe("Teljesítés dátuma (YYYY-MM-DD)"),
  paid_at: z.string().optional().describe("Fizetés dátuma (YYYY-MM-DD)"),
  category: z.enum(SPENDING_CATEGORIES).describe("Kategória"),
  comment: z.string().optional().describe("Megjegyzés"),
  invoice_number: z.string().optional().describe("Számlaszám"),
  invoice_date: z.string().optional().describe("Számla kelte (YYYY-MM-DD)"),
  due_date: z.string().optional().describe("Fizetési határidő (YYYY-MM-DD)"),
  payment_method: paymentMethodSchema.describe("Fizetési mód"),
  partner_id: z.number().optional().describe("Partner ID"),
};

/** SpendingSave's optional fields: a PUT that leaves one out clears it on the spending. */
export const SPENDING_OPTIONAL_FIELDS = ["conversion_rate", "paid_at", "comment", "invoice_number", "invoice_date", "due_date", "partner_id"] as const;

export function registerSpendingTools(
  server: McpServer,
  client: BillingoClient,
  store: ConfirmationStore = new ConfirmationStore(),
) {
  server.registerTool(
    "list_spending",
    {
      description: "Költségek listázása szűrőkkel",
      inputSchema: z.object({
        page: z.number().default(1).describe("Oldalszám"),
        per_page: z.number().default(25).describe("Elemek száma oldalanként"),
        spending_date_from: z.string().optional().describe("Kezdő dátum (YYYY-MM-DD), a spending_date szerinti dátumra"),
        spending_date_to: z.string().optional().describe("Vég dátum (YYYY-MM-DD), a spending_date szerinti dátumra"),
        spending_date: z.enum(SPENDING_DATE_TYPES).optional().describe("Melyik dátumra szűr a tartomány: teljesítés (alapértelmezett), fizetési határidő vagy számla kelte"),
        payment_status: z.enum(SPENDING_PAYMENT_STATUSES).optional().describe("Fizetési státusz"),
        category: z.enum(SPENDING_CATEGORIES).optional().describe("Kategória szűrő"),
        q: z.string().optional().describe("Keresés"),
      }),
      annotations: { title: "List Spending", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (params: Record<string, unknown>) => {
      const result = await client.get("/spendings", spendingListQuery(params));
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "get_spending",
    {
      description: "Költség adatainak lekérése ID alapján",
      inputSchema: z.object({
        spending_id: z.number().describe("A költség ID-ja"),
      }),
      annotations: { title: "Get Spending", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async ({ spending_id }: { spending_id: number }) => {
      const result = await client.get(`/spendings/${spending_id}`);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "create_spending",
    {
      description: "Új költség rögzítése. Egy költség egy rekord a végösszegeivel: tételei nincsenek.",
      inputSchema: z.object(spendingSaveShape),
      annotations: { title: "Create Spending", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (params: Record<string, unknown>) => {
      const result = await client.post("/spendings", params);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "update_spending",
    {
      description: "Költség módosítása. A TELJES költséget küldi, nem csak a változó mezőket: előbb kérd le a get_spending eszközzel, és a változatlan mezőket is add meg.",
      inputSchema: z.object({ spending_id: z.number().describe("A költség ID-ja"), ...spendingSaveShape, confirmation_id: confirmationIdSchema }),
      annotations: { title: "Update Spending", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    withConfirmation<{ spending_id: number; [key: string]: unknown }>({
      server,
      store,
      tool: "update_spending",
      describe: async (args) => {
        const unsent = SPENDING_OPTIONAL_FIELDS.filter((f) => args[f] === undefined);
        return [
          `Költség felülírása a megadott teljes rekorddal, visszavonhatatlan:`,
          await namedLine(client, "Költség", `/spendings/${args.spending_id}`, args.spending_id),
          unsent.length > 0 ? `Ezek a mezők nincsenek megadva, a költségen üresek lesznek: ${unsent.join(", ")}` : "Minden választható mező meg van adva.",
        ].join("\n");
      },
      run: async (args) => {
        const { spending_id, confirmation_id: _confirmation, ...body } = args;
        const result = await client.put(`/spendings/${spending_id}`, body);
        return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
      },
    }),
  );

  server.registerTool(
    "delete_spending",
    {
      description: "Költség törlése",
      inputSchema: z.object({
        spending_id: z.number().describe("A költség ID-ja"),
        confirmation_id: confirmationIdSchema,
      }),
      annotations: { title: "Delete Spending", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    withConfirmation<{ spending_id: number }>({
      server,
      store,
      tool: "delete_spending",
      describe: async ({ spending_id }) => `Költség törlése, visszavonhatatlan:\n${await namedLine(client, "Költség", `/spendings/${spending_id}`, spending_id)}`,
      run: async ({ spending_id }) => {
        await client.delete(`/spendings/${spending_id}`);
        return { content: [{ type: "text" as const, text: `Költség ${spending_id} sikeresen törölve.` }] };
      },
    }),
  );
}
