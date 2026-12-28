/**
 * PUT /partners/{id} replaces the whole partner: Billingo clears the fields that are left out of the body
 * (measured on the live API with a test partner). So update_partner reads the partner first, and sends back
 * what the caller did not give.
 */

/** Billingo API v3 Partner (OpenAPI 3.0.15) without the read-only id. */
export const PARTNER_FIELDS = [
  "name", "address", "emails", "taxcode", "iban", "swift", "account_number", "phone", "general_ledger_number", "tax_type",
  "custom_billing_settings", "group_member_tax_number", "giro_settings", "partner_shipping", "internal_comment", "partner_show_type",
] as const;

export type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The value without its empty parts (null, "", [], {}); undefined when nothing is left. */
function withoutEmpty(value: unknown): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  if (Array.isArray(value)) return value.length > 0 ? value : undefined;
  if (!isRecord(value)) return value;
  const kept = Object.entries(value).map(([k, v]) => [k, withoutEmpty(v)] as const).filter(([, v]) => v !== undefined);
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** Whether the answer is the record with this id. */
export function isRecordOf(id: number, answer: unknown): answer is Fields {
  return isRecord(answer) && answer.id === id;
}

/**
 * What the record has now in these fields, with the given values over it. An empty value that the caller gives
 * ("" or []) is sent: that is how a field is cleared.
 */
export function fillFromRecord(fields: readonly string[], current: Fields, given: Fields): Fields {
  const body: Fields = {};
  for (const field of fields) {
    const value = withoutEmpty(current[field]);
    if (value !== undefined) body[field] = value;
  }
  for (const [field, value] of Object.entries(given)) {
    if (value === undefined) continue;
    const old = body[field];
    body[field] = isRecord(value) && isRecord(old) ? { ...old, ...value } : value;
  }
  return body;
}

/** The body of PUT /partners/{id}. An answer that is not this partner would clear everything, so it stops here. */
export function partnerUpdateBody(partnerId: number, current: unknown, given: Fields): Fields {
  if (!isRecordOf(partnerId, current)) throw new Error("A partner nem olvasható a Billingóból, a módosítás nem ment el.");
  const body = fillFromRecord(PARTNER_FIELDS, current, given);
  // A tax number and "has none" exclude each other: what the caller says now drops the old other one.
  if (given.taxcode && given.tax_type === undefined && body.tax_type === "NO_TAX_NUMBER") delete body.tax_type;
  if (given.tax_type === "NO_TAX_NUMBER" && given.taxcode === undefined) delete body.taxcode;
  return body;
}
