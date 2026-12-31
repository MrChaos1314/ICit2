# Inventory file and database format

ICit2 uses a binary file conventionally named `inventory.icit`. The first eight bytes identify the storage format. Both formats carry the same SQLite database. Protection belongs to the file and cannot change through a preference merge.

## Unencrypted files since ICit2 0.18

An unencrypted file starts with the eight ASCII bytes `ICIT2PL1`, immediately followed by a complete SQLite database beginning with `SQLite format 3\0`. It has no credentials, key or authentication tag. ICit2 validates the database on opening. It never retries an encrypted file as plaintext after a failed unlock. Older apps cannot read this format.

## Password-protected files

The original version 1 encryption envelope is unchanged.

| Offset | Length   | Contents                                               |
| ------ | -------- | ------------------------------------------------------ |
| 0      | 8        | ASCII `ICIT2DB1`                                       |
| 8      | 16       | Cryptographically random PBKDF2 salt                   |
| 24     | 12       | Fresh AES-GCM nonce for this save                      |
| 36     | 4        | PBKDF2 iteration count, unsigned big-endian: 600000    |
| 40     | variable | Encrypted SQLite bytes followed by the 16-byte GCM tag |

The full 40-byte header is authenticated as GCM additional data. A new nonce is generated on every encryption. The salt persists for a session; changing credentials generates a new salt. Only version 1 and its fixed KDF parameters are accepted, preventing an imported file from selecting an unbounded KDF workload.

The KDF input is UTF-8 `JSON.stringify([username.trim().normalize('NFC'), password])`. Username is case-sensitive; surrounding whitespace is removed, Unicode is normalized, and password bytes are otherwise unchanged. Derivation uses PBKDF2-HMAC-SHA-256, 600,000 iterations, and a 256-bit nonextractable AES-GCM CryptoKey through Web Crypto. No username or password verifier is saved in cleartext. The username should not be treated as extra entropy; choose a strong password.

## Shared SQLite schema

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE attachments (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL,
  kind TEXT NOT NULL, data BLOB NOT NULL
);
```

`meta` stores schema version `1` and the inventory UUID. `records.kind` is `component`, `preset`, `project`, `build`, `import`, or `preferences`; data is JSON. A project stores normalized BOM rows and inventory selections; a build stores a unique application ID, timestamp, project reference, multiplier, exclusions, and before/after stock receipts. File bytes are in SQLite BLOBs, not outside paths. Component records reference immutable attachment IDs. `PRAGMA quick_check` runs when opening a file, followed by record validation. The app rejects unsupported schema versions instead of silently migrating them.

ICit2 0.2 extends the record kinds without changing the SQLite tables or encryption envelope. It can open 0.1 inventories. ICit2 0.1 rejects files containing project/build records; update every device before sharing a BOM-enabled vault.

ICit2 0.3 adds an optional `supplierData` map to component records, keyed by LCSC/Mouser/DigiKey. Each snapshot contains source identity, availability, nullable available quantity, latest successful check time, latest attempt/error, and extracted product details. A failed refresh retains the previous successful snapshot. Supplier quantities are independent of the component's owned `stock`. Snapshots are encrypted and merged with their component; refresh-on-open preferences are stored only in device localStorage and default off.

ICit2 0.4 adds optional component fields without changing the envelope or tables: `categoryOrigin` (`mode: manual`, or `mode: supplier` with provider and last assigned category), and `warningResolutions` keyed by `stock` or `supplier:<provider>`. A resolution stores a condition signature, `accepted` or `later` mode, an optional `YYYY-MM-DD` availability date, and its update timestamp. These fields share the component revision and are included in encrypted file sync and readable JSON. CSV/XLSX do not preserve warning preferences or category provenance. Warning signatures exclude check timestamps; changed/resolved conditions retire acknowledgments on normal saves. Deferred warnings reactivate when the local calendar reaches the saved date. Older apps can read the inventory but do not apply these reminder/category rules; use 0.4 on each device for consistent behavior.

ICit2 0.5 adds `import` receipts: file, normalized worksheet, and mapped part/quantity SHA-256 fingerprints; supplier and optional order reference; processed source-row hashes and line identities; source filename/sheet; timestamp; action; and affected component IDs. Selected stock changes and their receipt commit in one SQLite transaction. Reimports check the live receipt history before writing. Partial imports retain only processed lines. Skipped existing records and skipped repeats within one sheet remain eligible until imported or explicitly registered as already received. The optional `separateOrder` flag records an explicitly confirmed repeat purchase. The supplier and order reference identify that purchase when resuming it, even if another receipt covers the same spreadsheet. Receipts merge as ordinary records and are included in readable JSON; CSV/XLSX do not preserve this ledger. Versions before 0.5 reject the new record kind, so update all sharing devices.

ICit2 0.11 allows removing individual import-history records. Removal writes a normal revision tombstone; duplicate checks ignore it, while merges retain its ancestry to prevent older copies from restoring it. It does not undo stock additions or remove components, files, or other receipts. A subsequent import creates a new receipt with a new ID and uses the usual stock-review rules. No database format change is required.

Components may also contain `countCheck` (check UUID, verified/estimated/unverified confidence, local date, observed stock snapshot, recheck interval in days). Normal saves invalidate unchanged check metadata when the stock value changes; explicit physical checks generate a fresh check UUID. Metadata-only edits do not invalidate counts. Reminder age uses calendar days, and no network requests are made for due checks.

Duplicate cleanup combines reviewed records, keeps their attachments, and writes source tombstones with `mergedInto`. The retained component records `mergedFrom` and `alternateSuppliers`; alternate supplier identifiers participate in import matching and search. Conflicting descriptions and KiCad references are retained as attributes. Live BOM project selections are relinked in the same transaction and their approval cleared. Immutable build receipts retain their historical component IDs; their source tombstones remain in the database. Unrelated concurrent changes still require ordinary merge conflict review.

ICit2 0.6 adds optional `supplierData[provider].image` metadata (source URL, attachment ID, status, check/attempt timestamps, and error). Downloaded image bytes live in the existing attachments table and are referenced by `attachmentIds`. Their IDs are `supplier-image-` plus the SHA-256 of the bytes; matching images reuse a single immutable attachment. Manual attachments retain their ordinary IDs and are preferred as thumbnails. Refresh saves the updated component and its image in one transaction; failed image fetches retain the previous attachment. Image errors extend supplier warning signatures only while present, preserving existing acknowledgments when no image error exists. There is no envelope or table change; use 0.6 on every device for consistent image-refresh behavior.

Each record has a stable ID (normally a UUID; preferences use a fixed singleton ID), a unique revision UUID, an `ancestors` array, and creation/update timestamps. Updates include the previous revision and its ancestors. Timestamps are display metadata, not merge ordering. Deletion writes a tombstone with the same ID and new ancestry; the preference record cannot be deleted. Records with identical revisions are unchanged; ancestor relationships permit automatic updates; unrelated branches create a conflict. Resolving a conflict records both histories as ancestors so the same conflict does not recur on the next merge. Merge requires the same inventory UUID.

Ancestry and unused attachments are deliberately retained in version 1. Concurrent additions with different record IDs are not automatically coalesced, even when part numbers match. Spreadsheet duplicate handling is separate from revision merging.

Readable JSON export is an interchange report, not an encrypted backup and not currently an import format. Use `.icit` for lossless transfer of the database, attachments, identity, and history. CSV/XLSX flatten the core component fields for external tools.

ICit2 0.7 adds read-only media previews without changing the encrypted envelope, tables, or attachment representation. Viewer selection, zoom, camera, parsed geometry, and worker state are transient and are not written into the inventory. Previewing does not modify component revisions or owned stock.

ICit2 0.8 removes storage-location controls and spreadsheet fields. Legacy `location` values in existing records remain inert for compatibility; opening a vault does not rewrite its history. Resource badges are derived from existing attachment metadata and valid web links, without downloading files or changing records.

ICit2 0.9 keeps multi-selection transient. Bulk out-of-stock changes use ordinary component revisions in one SQLite transaction, retain exact/approximate stock modes, and keep attachments and supplier data. The review checks selected stock for changes or deletion before applying; concurrent non-stock metadata is preserved. Quantity changes follow the existing physical-count confidence and warning rules.

ICit2 0.10 adds optional `kicad.matches`, keyed by attachment ID. Each entry records quality (`exact`, `nearest`, or `unverified`), basis, component identity, and optional source URL, footprint reference, library version and manual-review flags. Bytes stay in the existing attachment table. Changing the component part/manufacturer/package makes an old assessment unverified; it does not delete files. Duplicate cleanup retains these per-file assessments, preferring the retained record on collisions. Stable CAD attachment IDs include their type and SHA-256 content hash. Selection, search, and download progress remain transient.

ICit2 0.12 bulk resource downloads optionally store `resourceDownloads`, mapping a datasheet source URL to its attachment ID and check time. PDF IDs use a `resource-datasheet-` prefix plus a SHA-256 content hash; unchanged files are reused. A newer download replaces that source's previous generated PDF reference while preserving other files and shared references. Old bytes remain for merge compatibility. Images and KiCad files reuse their existing content-ID and match-metadata formats. Stock is never changed by category/resource refresh. Sidebar collapse preferences stay in local device settings, outside the vault.

ICit2 0.13 adds no vault format changes. The light/dark choice is stored in local storage under `icit2-theme`, outside the encrypted inventory, and defaults to light. If preference storage is unavailable, the appearance toggle still works for the current session.

ICit2 0.14 moves preferences into a singleton `preferences` record with ID `inventory-preferences`. Its `values` contains `theme` (`light` or `dark`), `autoLock` (0, 5, 15, or 30 minutes), `sidebar` (collapsed booleans for `workbench`, `categories`, and `tools`), and `supplierRefresh` (`onOpen` boolean and `provider`: `per-part`, `LCSC`, `Mouser`, or `DigiKey`). It uses the same revisions and ancestry as other records. Concurrent preference edits require choosing one complete preference set; the merge applies that set immediately without triggering a supplier refresh. It is included in encrypted exports, file/Git sync, and readable JSON, but not CSV/XLSX.

Inventories without a preference record adopt the current device settings on first unlock; existing saved preferences always take precedence. Local storage remains a fallback cache, including the theme used before unlock. A theme change on the lock screen is local only; unlocking restores the inventory's theme. Supplier refresh uses the restored setting once per unlock and remains off by default. The encryption envelope and tables are unchanged, but versions before 0.14 reject the new record kind: update every sharing device before saving an inventory with 0.14.
