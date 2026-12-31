# Compare inventories

Open your inventory, then choose **Library tools → Compare inventories**. Select the other person's `.icit` file. For a protected file enter its username and password. For an unencrypted file, choose **Open for comparison** directly in ICit2 0.18 or newer. The protection of your open file stays the same. Anyone with an unencrypted copy can open the entire inventory, including its history and embedded files.

The **Parts** view shows your records and the other inventory's records side by side, including stock and component values. Search or filter to see matching identifiers, records needing review, missing matches, or records found only in the other file.

Matching uses manufacturer part numbers or supplier-qualified catalog numbers, including alternate suppliers. Different or missing manufacturer/package information and ambiguous duplicate records require review. ICit2 checks explicit packages and KiCad footprints separately. A common footprint cannot resolve a package mismatch, and conflicting footprints require review even when the packages match. Names, resistance, capacitance, or inductance alone do not establish equivalence. Parts without identifiers stay separate. Check ratings, footprint and pinout before substituting a component.

For **Project availability**, first save a BOM using **Project BOMs**. Choose that project and the number of builds in the comparison. Each inventory is checked separately. Repeated requirements for the same part are added together before checking its stock; excluded rows remain excluded. Unknown or approximate stock requires a physical count, and ambiguous matches cannot confirm availability. Saved choices and approvals from your own inventory are not transferred to another inventory. When the BOM requests a supplier part number, both the supplier and number must match the same primary or alternate listing for automatic approval, even with an exact MPN. Without a supplier part requirement, equivalent parts may come from different suppliers.

The comparison only reads a snapshot. It does not reserve stock, deduct quantities, import components, combine inventories, change preferences, or change where your inventory is saved. Close the dialog and select the file again to compare a newer copy. If the files share an inventory ID, ICit2 warns that their stock may describe the same physical parts.

The desktop startup file is a separate, device-local setting. Fresh installations have none selected; your chosen path is not distributed with the application or another person's inventory.
