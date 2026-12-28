# Billingo MCP Server

An MCP (Model Context Protocol) server for the [Billingo](https://www.billingo.hu/) invoicing API (v3). This server enables AI assistants like Claude to manage invoices, partners, products, expenses, and more through natural language.

[Magyar nyelvű dokumentáció lentebb / Hungarian docs below](#magyar)

## Remote Usage (connectors.hu)

If you don't want to install locally, [connectors.hu](https://connectors.hu) provides a unified access point to Billingo (and other Hungarian business APIs). connectors.hu handles authentication and exposes `billingo_*` namespaced tools to your AI agent (Claude Code, Claude Desktop, etc.).

**[Connect via connectors.hu](https://connectors.hu)**

---

## Features

- **Documents/Invoices** — Create, list, cancel, copy, download PDF, send via email, manage payments, check NAV Online Szamla status
- **Partners** — Create, update, delete and search customers/suppliers
- **Products** — Manage your product/service catalog
- **Bank Accounts** — CRUD operations for company bank accounts
- **Spending/Expenses** — Track and manage business expenses
- **Document Export** — Export invoices to Excel/CSV
- **Organization** — Retrieve your company data
- **Utilities** — Verify tax numbers via NAV, get MNB currency exchange rates, list document blocks

## Available Tools (35+)

| Category | Tools |
|---|---|
| Documents | `list_documents`, `get_document`, `create_document`, `cancel_document`, `delete_draft`, `create_from_proforma`, `create_from_draft`, `create_modification_document`, `copy_document`, `download_document`, `get_document_public_url`, `send_document` |
| Payments | `get_payment`, `update_payment`, `delete_payment`, `get_online_szamla_status` |
| Partners | `list_partners`, `get_partner`, `create_partner`, `update_partner`, `delete_partner` |
| Products | `list_products`, `get_product`, `create_product`, `update_product`, `delete_product` |
| Bank Accounts | `list_bank_accounts`, `get_bank_account`, `create_bank_account`, `update_bank_account`, `delete_bank_account` |
| Spending | `list_spending`, `get_spending`, `create_spending`, `update_spending`, `delete_spending` |
| Export | `create_document_export`, `download_document_export` |
| Organization | `get_organization` |
| Utilities | `check_tax_number`, `get_currency_rates`, `list_document_blocks` |

## Confirmations

The tools that cannot be undone or that reach someone outside ask for a confirmation before they write anything: `create_document` (any type except `draft`), `cancel_document`, `create_from_proforma`, `create_from_draft`, `create_modification_document`, `copy_document`, `send_document`, `update_payment`, `delete_payment`, `delete_draft`, `delete_partner`, `delete_product`, `update_spending`, `delete_spending`, `delete_bank_account`.

- **Clients with elicitation** (MCP form elicitation): the server shows the user a summary (customer, items, net / VAT / gross, payment method, email recipients) and runs the tool only after an accept with the box checked. A decline or a cancel runs nothing.
- **Clients without elicitation**: the first call returns the summary and a `confirmation_id`, and nothing is written. A second call with the same arguments plus that id runs the tool. The id is single-use, bound to the tool and its arguments, and valid for 5 minutes.
  This path is a brake, not a lock: the model itself receives the id, so it depends on the model showing the summary to the user and waiting for an answer. Only elicitation asks the user directly.

Read-only tools and creating a draft are not affected.

## Updating a partner

`update_partner` needs only the fields that change. Billingo's own update replaces the whole partner, so the tool reads the partner first and sends its other fields back as they were. An empty value (`""` or `[]`) clears a field.

**Version 2.0.0 and earlier** sent only the given fields, and Billingo cleared the ones that were left out: e-mail addresses, phone, bank account, ledger number, billing settings, internal comment. If you updated partners with an earlier version, check these fields on them.

## Product prices

Billingo takes either a net or a gross price for a product, never both. `create_product` and `update_product` send `unit_price` as the one that `unit_price_type` says (`net` when it is left out). `update_product` needs only the fields that change: it reads the product first and sends the rest back. If only the VAT rate changes, the net price stays.

**Version 2.0.0 and earlier** sent `unit_price` in a field that products do not have, and Billingo refuses such a call.

## Skills

The server ships four billing guides with the tools, as MCP skills (the skills extension, SDK v2.4+), so a client that supports skills can load the rules when they are needed:

- `issue-invoice`: the checks before issuing (no duplicate, the right partner and block, net or gross, the VAT code is the user's decision), and what to do after issuing.
- `choose-payment-method`: `wire_transfer` vs `elore_utalas` vs `online_bankcard`, and the `paid` flag.
- `handle-nav-rejection`: reading the NAV Online Számla status (`sent` is not accepted), and fixing a wrong invoice with a cancellation and a reissue.
- `add-partner-with-tax-number`: `tax_type` (`HAS_TAX_NUMBER`, `NO_TAX_NUMBER`, `FOREIGN`) and the Hungarian tax number.

For clients that do not support skills yet, each guide is also a prompt named `skill-<name>`. The guides are in `skills/`.

## Prerequisites

- Node.js 20+
- A [Billingo](https://www.billingo.hu/) account with an API v3 key ([generate one here](https://app.billingo.hu/api-key))

## Local Installation

```bash
git clone https://github.com/Szotasz/billingo-mcp.git
cd billingo-mcp
npm install
npm run build
```

## Configuration

### Claude Code

Add to your `~/.claude/settings.json`:

```json
{
  "mcpServers": {
    "billingo": {
      "command": "node",
      "args": ["/path/to/billingo-mcp/dist/cli.js"],
      "env": {
        "BILLINGO_API_KEY": "your-billingo-api-key"
      }
    }
  }
}
```

### Claude Desktop

Add to your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "billingo": {
      "command": "node",
      "args": ["/path/to/billingo-mcp/dist/cli.js"],
      "env": {
        "BILLINGO_API_KEY": "your-billingo-api-key"
      }
    }
  }
}
```

## Usage Examples

Once configured, you can ask your AI assistant:

- "List my invoices from last month"
- "Create an invoice for partner X with 2 items"
- "Download invoice #123 as PDF"
- "Check the tax number 12345678-1-42"
- "What is today's EUR/HUF exchange rate?"
- "Show me unpaid invoices"
- "Send invoice #456 to client@example.com"

## Support

If you find this project useful, you can support the development:

[![Support on Donably](https://img.shields.io/badge/Support-Donably-18b8c4)](https://www.donably.com/ai-a-mindennapokban-szabolccsal)

## License

MIT

---

<a name="magyar"></a>

# Billingo MCP Szerver (Magyar)

MCP (Model Context Protocol) szerver a [Billingo](https://www.billingo.hu/) számlázó API-hoz (v3). Ezzel a szerverrel AI asszisztensek (pl. Claude) természetes nyelven kezelhetik a számlákat, partnereket, termékeket, költségeket és egyéb számlázási feladatokat.

## Távoli használat (connectors.hu)

Ha nem szeretnéd helyben telepíteni, a [connectors.hu](https://connectors.hu) egységes hozzáférési pontot ad a Billingóhoz (és további magyar üzleti API-khoz). A connectors.hu kezeli a hitelesítést, és a `billingo_*` namespacelt tool-okat hozzáférhetővé teszi az AI ügynököd számára (Claude Code, Claude Desktop, stb.).

**[Csatlakozás a connectors.hu-n](https://connectors.hu)**

## Funkciók

- **Számlák/Bizonylatok** — Létrehozás, listázás, sztornózás, másolás, PDF letöltés, e-mail küldés, fizetéskezelés, NAV Online Számla státusz
- **Partnerek** — Ügyfelek/szállítók kezelése (CRUD + keresés)
- **Termékek** — Termék/szolgáltatás katalógus kezelése
- **Bankszámlák** — Céges bankszámlák kezelése
- **Költségek** — Üzleti költségek rögzítése és kezelése
- **Dokumentum export** — Számlák exportálása Excel/CSV formátumban
- **Szervezet** — Cégadatok lekérése
- **Segédeszközök** — NAV adószám-ellenőrzés, MNB árfolyamok, számlatömbök listázása

## Megerősítés

A visszavonhatatlan és a kifelé ható eszközök írás előtt megerősítést kérnek: `create_document` (a `draft` kivételével minden típus), `cancel_document`, `create_from_proforma`, `create_from_draft`, `create_modification_document`, `copy_document`, `send_document`, `update_payment`, `delete_payment`, `delete_draft`, `delete_partner`, `delete_product`, `update_spending`, `delete_spending`, `delete_bank_account`.

- **Elicitationt támogató kliens**: a szerver összefoglalót mutat a felhasználónak (vevő, tételek, nettó / áfa / bruttó, fizetési mód, e-mail címzettek), és csak bepipált elfogadás után hajtja végre. Elutasítás vagy megszakítás esetén semmi nem történik.
- **Elicitation nélküli kliens**: az első hívás csak az összefoglalót és egy `confirmation_id`-t ad vissza, írás nincs. Ugyanazokkal a paraméterekkel és ezzel az azonosítóval hívva fut le. Az azonosító egyszer használható, az eszközhöz és a paraméterekhez kötött, és 5 percig érvényes.
  Ez az út fék, nem zár: az azonosítót maga a modell kapja meg, tehát azon múlik, hogy a modell megmutatja-e az összefoglalót a felhasználónak, és megvárja-e a válaszát. A felhasználót közvetlenül csak az elicitation kérdezi meg.

Az olvasó eszközöket és a piszkozat létrehozását ez nem érinti.

## Partner módosítása

Az `update_partner` eszköznek elég a változó mezőket megadni. A Billingo a módosításkor a teljes partnert lecseréli, ezért az eszköz előbb beolvassa a partnert, és a többi mezőjét változatlanul küldi vissza. Üres érték (`""` vagy `[]`) kiüríti a mezőt.

**A 2.0.0 és a korábbi verziók** csak a megadott mezőket küldték el, és a Billingo a kihagyottakat kiürítette: e-mail-címek, telefon, bankszámla, főkönyvi szám, számlázási beállítások, belső megjegyzés. Ha korábbi verzióval módosítottál partnert, nézd át rajta ezeket a mezőket.

## Termékek ára

A Billingo egy terméknél vagy nettó, vagy bruttó árat fogad el, a kettőt együtt nem. A `create_product` és az `update_product` a `unit_price` értéket olyan árként küldi, amilyet a `unit_price_type` mond (ha nincs megadva, nettó). Az `update_product` eszköznek elég a változó mezőket megadni: előbb beolvassa a terméket, és a többi mezőjét visszaküldi. Ha csak az áfakulcs változik, a nettó ár marad.

**A 2.0.0 és a korábbi verziók** a `unit_price` értéket olyan mezőben küldték, amely a termékeknél nem létezik, és a Billingo az ilyen hívást visszautasítja.

## Skillek

A szerver az eszközök mellé négy számlázási útmutatót is ad MCP skillként (skills-kiterjesztés, SDK v2.4+), így a skilleket támogató kliens akkor tölti be a szabályokat, amikor szükség van rájuk:

- `issue-invoice`: a kiállítás előtti ellenőrzések (nincs-e már számla, a jó partner és számlatömb, nettó vagy bruttó, az áfakulcs a felhasználó döntése), és a teendők a kiállítás után.
- `choose-payment-method`: `wire_transfer`, `elore_utalas` vagy `online_bankcard`, és a `paid` jelölés.
- `handle-nav-rejection`: a NAV Online Számla státusz olvasása (a `sent` még nem elfogadás), és a hibás számla javítása sztornóval és újrakiállítással.
- `add-partner-with-tax-number`: a `tax_type` (`HAS_TAX_NUMBER`, `NO_TAX_NUMBER`, `FOREIGN`) és a magyar adószám.

A skilleket még nem támogató kliensnek minden útmutató `skill-<név>` nevű promptként is elérhető. Az útmutatók a `skills/` mappában vannak.

## Előfeltételek

- Node.js 20+
- [Billingo](https://www.billingo.hu/) fiók API v3 kulccsal ([generálás itt](https://app.billingo.hu/api-key))

## Helyi telepítés

```bash
git clone https://github.com/Szotasz/billingo-mcp.git
cd billingo-mcp
npm install
npm run build
```

## Beállítás

### Claude Code

Add hozzá a `~/.claude/settings.json` fájlhoz:

```json
{
  "mcpServers": {
    "billingo": {
      "command": "node",
      "args": ["/elérési/út/billingo-mcp/dist/cli.js"],
      "env": {
        "BILLINGO_API_KEY": "a-te-billingo-api-kulcsod"
      }
    }
  }
}
```

### Claude Desktop

Add hozzá a Claude Desktop konfighoz (`~/Library/Application Support/Claude/claude_desktop_config.json` macOS-en):

```json
{
  "mcpServers": {
    "billingo": {
      "command": "node",
      "args": ["/elérési/út/billingo-mcp/dist/cli.js"],
      "env": {
        "BILLINGO_API_KEY": "a-te-billingo-api-kulcsod"
      }
    }
  }
}
```

## Használati példák

A beállítás után az AI asszisztensnek mondhatod:

- "Listázd az elmúlt havi számláimat"
- "Készíts egy számlát X partnernek 2 tétellel"
- "Töltsd le a 123-as számlát PDF-ben"
- "Ellenőrizd a 12345678-1-42 adószámot"
- "Mi a mai EUR/HUF árfolyam?"
- "Mutasd a kifizetetlen számlákat"
- "Küldd el a 456-os számlát a ugyfel@pelda.hu címre"

## Támogatás

Ha hasznosnak találtad ezt a projektet, támogathatod a fejlesztést:

[![Támogass a Donably-n](https://img.shields.io/badge/T%C3%A1mogat%C3%A1s-Donably-18b8c4)](https://www.donably.com/ai-a-mindennapokban-szabolccsal)

## Licensz

MIT
