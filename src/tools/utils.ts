import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import type { BillingoClient } from "../billingo-client.js";

// The only form the API takes (OpenAPI 3.0.15, /utils/check-tax-number/{tax_number}): 12345678-1-42. It answers the
// first 8 digits alone with a 422, so they are refused here, with what to ask for.
const TAX_NUMBER = /^(\d{8})-?([1-5])-?(\d{2})$/;

export function registerUtilTools(
  server: McpServer,
  client: BillingoClient,
) {
  server.registerTool(
    "check_tax_number",
    {
      description: "Adószám ellenőrzése a NAV rendszerében. Visszaadja a cég nevét és címét ha érvényes.",
      inputSchema: z.object({
        tax_number: z.string()
          .regex(TAX_NUMBER, "A teljes, 11 számjegyű adószám kell (pl. 12345678-1-42), az első 8 számjegy nem elég. A hiányzó számjegyeket kérd el, ne találd ki.")
          .describe("Ellenőrizendő adószám, mind a 11 számjegy (pl. 12345678-1-42)"),
      }),
      annotations: { title: "Check Tax Number", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async ({ tax_number }: { tax_number: string }) => {
      const result = await client.get(`/utils/check-tax-number/${tax_number.replace(TAX_NUMBER, "$1-$2-$3")}`);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "get_currency_rates",
    {
      description: "Aktuális MNB árfolyamok lekérése",
      inputSchema: z.object({
        from: z.string().default("HUF").describe("Forrás pénznem"),
        to: z.string().describe("Cél pénznem (pl. EUR, USD)"),
        date: z.string().optional().describe("Dátum (YYYY-MM-DD), alapértelmezett: mai nap"),
      }),
      annotations: { title: "Get Currency Rates", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (params: Record<string, unknown>) => {
      const result = await client.get("/currencies", params as Record<string, string | number | boolean | undefined>);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );

  server.registerTool(
    "list_document_blocks",
    {
      description: "Dokumentum blokkok (számlatömbök) listázása. Számla létrehozásához szükséges a block_id.",
      inputSchema: z.object({}),
      annotations: { title: "List Document Blocks", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async () => {
      const result = await client.get("/document-blocks");
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    },
  );
}
