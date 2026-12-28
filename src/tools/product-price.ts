/**
 * A product has no unit_price in the Billingo API, unlike a document line. It takes net_unit_price or
 * gross_unit_price, exactly one of them: none and both are a 422, on create and on update (measured on the live
 * API with a test product). So the tools' unit_price and unit_price_type become that one field.
 */
import { fillFromRecord, isRecordOf, type Fields } from "./partner-update.js";

/** Billingo API v3 Product (OpenAPI 3.0.15) without the read-only id and the two prices. */
export const PRODUCT_FIELDS = [
  "name", "comment", "currency", "vat", "unit", "general_ledger_number", "general_ledger_taxcode", "entitlement", "ean", "sku",
  "is_manage", "purchase_price", "is_generate_erase_code", "connect_product_id", "apply_discount", "apply_quantity", "is_connect_product",
  "is_deposit_fee",
] as const;

/** The given fields as the API takes them. Without unit_price_type the price is net. */
export function withProductPrice({ unit_price, unit_price_type, ...rest }: Fields): Fields {
  if (unit_price !== undefined) return { ...rest, [unit_price_type === "gross" ? "gross_unit_price" : "net_unit_price"]: unit_price };
  if (unit_price_type === "gross") throw new Error("A unit_price_type mellé unit_price is kell, a kérés nem ment el.");
  return rest;
}

/**
 * The body of PUT /products/{id}. Without a new price one of the old two goes back. The record does not say which
 * one was typed in, but the gross is the safe one: the net worked out of it is the same again, while a rounded net
 * can lose the gross (10.00 at 27% is net 7.87, and that gives 9.99). With a new VAT rate the net stays.
 */
export function productUpdateBody(productId: number, current: unknown, given: Fields): Fields {
  if (!isRecordOf(productId, current)) throw new Error("A termék nem olvasható a Billingóból, a módosítás nem ment el.");
  const body = fillFromRecord(PRODUCT_FIELDS, current, withProductPrice(given));
  if (given.unit_price !== undefined) return body;
  const price = body.vat === current.vat && typeof current.gross_unit_price === "number" ? "gross_unit_price" : "net_unit_price";
  if (typeof current[price] !== "number") throw new Error("A terméknek nincs megtartható ára, adj meg unit_price értéket. A módosítás nem ment el.");
  return { ...body, [price]: current[price] };
}
