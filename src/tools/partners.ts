import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import type { BillingoClient } from "../billingo-client.js";
import { ConfirmationStore, confirmationIdSchema, withConfirmation } from "../confirm.js";
import { namedLine } from "../summaries.js";
import { partnerTaxTypeSchema } from "./partner-tax-types.js";
import { partnerUpdateBody } from "./partner-update.js";
import { paymentMethodSchema } from "./payment-methods.js";

const AddressSchema = z.object({
  country_code: z.string().default("HU").describe("Országkód (ISO 3166-1 alpha-2)"),
  post_code: z.string().describe("Irányítószám"),
  city: z.string().describe("Város"),
  address: z.string().describe("Utca, házszám"),
});

export function registerPartnerTools(
  server: McpServer,
  client: BillingoClient,
  store: ConfirmationStore = new ConfirmationStore(),
) {
  server.registerTool(
    "list_partners",
    {
      description: "Partnerek listázása szűrőkkel",
      inputSchema: z.object({
        page: z.number().default(1).describe("Oldalszám"),
        per_page: z.number().default(25).describe("Elemek száma oldalanként"),
        query: z.string().optional().describe("Keresés név, adószám vagy e-mail alapján"),
      }),
      annotations: { title: "List Partners", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (params: Record<string, unknown>) => {
      const result = await client.get("/partners", params as Record<string, string | number | boolean | undefined>);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "get_partner",
    {
      description: "Partner adatainak lekérése ID alapján",
      inputSchema: z.object({
        partner_id: z.number().describe("A partner ID-ja"),
      }),
      annotations: { title: "Get Partner", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async ({ partner_id }: { partner_id: number }) => {
      const result = await client.get(`/partners/${partner_id}`);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "create_partner",
    {
      description: "Új partner (ügyfél/szállító) létrehozása",
      inputSchema: z.object({
        name: z.string().describe("Partner neve"),
        address: AddressSchema.describe("Partner címe"),
        emails: z.array(z.string()).optional().describe("E-mail címek"),
        taxcode: z.string().optional().describe("Adószám"),
        iban: z.string().optional().describe("IBAN bankszámlaszám"),
        swift: z.string().optional().describe("SWIFT/BIC kód"),
        account_number: z.string().optional().describe("Bankszámlaszám"),
        phone: z.string().optional().describe("Telefonszám"),
        general_ledger_number: z.string().optional().describe("Főkönyvi szám"),
        tax_type: partnerTaxTypeSchema.optional().describe("Adó típus: HAS_TAX_NUMBER (belföldi adószámos), NO_TAX_NUMBER (adószám nélküli, pl. magánszemély), FOREIGN (külföldi)"),
        custom_billing_settings: z.object({
          payment_method: paymentMethodSchema.optional(),
          document_form: z.string().optional(),
          due_days: z.number().optional(),
          document_currency: z.string().optional(),
          template_language_code: z.string().optional(),
          discount: z.object({
            type: z.enum(["percent", "amount"]).optional(),
            value: z.number().optional(),
          }).optional(),
        }).optional().describe("Egyéni számlázási beállítások"),
        group_member_tax_number: z.string().optional().describe("Csoportos adószám"),
      }),
      annotations: { title: "Create Partner", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (params: Record<string, unknown>) => {
      const result = await client.post("/partners", params);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "update_partner",
    {
      description: "Partner adatainak módosítása. Elég azt megadni, ami változik: az eszköz előbb beolvassa a partnert, és a meg nem adott mezőket változatlanul küldi vissza. Mezőt üres értékkel (\"\" vagy []) lehet kiüríteni.",
      inputSchema: z.object({
        partner_id: z.number().describe("A partner ID-ja"),
        name: z.string().optional().describe("Partner neve"),
        // No default country here: it would make a foreign partner's address a Hungarian one.
        address: AddressSchema.extend({
          country_code: z.string().optional().describe("Országkód (ISO 3166-1 alpha-2); ha nincs megadva, a partner mostani országa marad"),
        }).optional().describe("Partner címe"),
        emails: z.array(z.string()).optional().describe("E-mail címek"),
        taxcode: z.string().optional().describe("Adószám"),
        iban: z.string().optional().describe("IBAN bankszámlaszám"),
        swift: z.string().optional().describe("SWIFT/BIC kód"),
        account_number: z.string().optional().describe("Bankszámlaszám"),
        phone: z.string().optional().describe("Telefonszám"),
        general_ledger_number: z.string().optional().describe("Főkönyvi szám"),
        tax_type: partnerTaxTypeSchema.optional().describe("Adó típus: HAS_TAX_NUMBER (belföldi adószámos), NO_TAX_NUMBER (adószám nélküli, pl. magánszemély), FOREIGN (külföldi)"),
      }),
      annotations: { title: "Update Partner", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params: { partner_id: number; [key: string]: unknown }) => {
      const { partner_id, ...body } = params;
      const current = await client.get(`/partners/${partner_id}`);
      const result = await client.put(`/partners/${partner_id}`, partnerUpdateBody(partner_id, current, body));
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "delete_partner",
    {
      description: "Partner törlése",
      inputSchema: z.object({
        partner_id: z.number().describe("A partner ID-ja"),
        confirmation_id: confirmationIdSchema,
      }),
      annotations: { title: "Delete Partner", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    withConfirmation<{ partner_id: number }>({
      server,
      store,
      tool: "delete_partner",
      describe: async ({ partner_id }) => `Partner törlése, visszavonhatatlan:\n${await namedLine(client, "Partner", `/partners/${partner_id}`, partner_id)}`,
      run: async ({ partner_id }) => {
        await client.delete(`/partners/${partner_id}`);
        return { content: [{ type: "text" as const, text: `Partner ${partner_id} sikeresen törölve.` }] };
      },
    }),
  );
}
