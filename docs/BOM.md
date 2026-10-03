# Projects and bills of materials

Open **Project BOMs** in the sidebar. BOM import describes the parts to consume; **Import components** describes parts you own. Importing or saving a BOM never deducts stock.

[BOM review screenshot](bom-review.png)

## Import and match

1. Export a component BOM from KiCad, Altium, or another CAD tool as CSV, TSV, XLSX, or XLS. KiCad XML netlists are also supported. Native schematic/PCB/project documents such as `.kicad_sch`, `.PcbDoc`, and `.BomDoc` are not BOM exports.
2. Choose the sheet/header row and check the mapped columns. Common KiCad `Reference`, `Value`, `Footprint`, `Quantity`, `DNP`, `MPN`, and `LCSC` headers and Altium `Designator`, `Comment`, `Manufacturer Part Number 1`, and `Fitted` headers are detected. Custom fields can be mapped manually. Exported manufacturer/supplier numbers give the strongest matches.
3. Set the number of boards/builds. Quantities are **per build**. If CAD already multiplied an export for a production run, use multiplier **1**. Without a quantity column, designators such as `R1,R2,R3`, `R1-R3`, or `R1..R3` provide the count. Blank quantities in a mapped quantity column require correction.
4. Review inventory selections. A unique exact manufacturer or scoped supplier part number is selected only when available identity/package fields do not conflict. Multiple bins with the same part number require a choice. Fuzzy names/values are suggestions, not electrical equivalence checks. Search can choose a different inventory part.
5. Resolve errors and acknowledge listed differences. You can correct reference/quantity fields and explicitly exclude a line. DNP/not-fitted/excluded lines start unchecked; including them requires acknowledging a warning. A receipt lists excluded lines, so an applied build may cover only your selected subset.

Included lines must have a matched inventory component and a positive whole-number quantity. Repeated designators, absent components, invalid build counts, and insufficient exact stock block the entire deduction. Multiple lines assigned to the same inventory record are combined before the shortage check. Splitting one BOM line across different inventory bins is not automatic; separate it into BOM rows first.

Try [`examples/kicad-bom-example.csv`](../examples/kicad-bom-example.csv) with the optional example inventory: one build consumes three RP2040s and excludes the DNP timer.

## Approximate stock

Levels such as “A few” or “Medium” do not imply a numeric count. For each approximate component, choose one of:

- Enter a **verified current count**. ICit2 checks it is sufficient, subtracts consumption, and switches the remaining stock to an exact count.
- Physically verify that enough parts are available and **set the remaining level manually**. The receipt records how many pieces were used, but the inventory retains a level. A record marked Empty requires a recount first.

## Apply and reuse

**Preview deduction** displays combined before/used/after amounts and warnings. **Apply stock deduction** updates all affected parts, the saved project, and a build receipt in one SQLite transaction. A failed transaction rolls back everything. Stock/project revision checks reject a stale preview, and each build ID can be applied only once.

The receipt appears when the operation succeeds. **Start another build** deliberately starts a new consumption event; saved projects recheck stock and clear prior warning approvals. A build multiplier is chosen afresh when reopening a saved project. History receipts describe the state at that build, not necessarily today's stock.

Build history, saved mappings, exclusions, and receipts are contained in the encrypted `.icit` file. Export the inventory as usual to transfer it to another device. Readable JSON export includes projects and receipts; an individual receipt can also be exported as unencrypted JSON. There is no automatic undo/replay of receipts; correct a mistaken stock count using the component editor after inspecting its receipt.

## Multiple devices

Use version 0.2 or later on every device. Older ICit2 versions reject BOM record types. Pull/open the latest vault before taking parts and push your changes before switching devices.

Concurrent builds on different devices can change the same stock record. The existing merge requires you to choose that record's state, then reconcile the physical count manually. Receipts merge as history; merging a receipt **does not replay a deduction** or automatically total independent builds. See [sync instructions](SYNC.md).

Export references: [KiCad schematic documentation](https://docs.kicad.org/9.0/en/eeschema/eeschema.pdf), [Altium BOM Report Manager](https://www.altium.com/documentation/altium-designer/preparing-for-manufacture/output-jobs/bom-report-manager).
