# Supplier updates

[Supplier update screenshot](supplier-updates.png)

Use **Supplier updates** at the top of the inventory, choose a provider, then click **Refresh all**. The batch covers the whole inventory, including components outside the current search/category filter. Each component also has a manual Refresh button. Stop refresh cancels remaining work; locking the inventory also cancels it. An already-started native HTTP request may finish, but its late result is ignored after cancellation.

Provider choices are **Each component's supplier**, **LCSC**, **Mouser**, and **DigiKey**. An explicit provider uses only that provider's configured product links. LCSC can resolve a saved `C` part number directly. For Mouser or DigiKey, add the provider's product URL in component Details, or a Product link under Files & CAD. Cross-provider lookup verifies the manufacturer part number; provider-specific SKUs are only compared within the same supplier. A missing link, mismatched part, or inaccessible page is reported instead of silently selecting another product.

## Manual by default

**Refresh once when I open an inventory on this device** starts **off**. If you enable it, one refresh runs after each inventory unlock, using the selected provider. Enabling the checkbox itself does not fetch. Preferences persist on this device, outside the shared vault. Switching providers, opening a component, editing stock, importing a spreadsheet, and saving a vault do not trigger a supplier refresh. There is no scheduled polling or automatic retry. Explicit supplier-link imports and the spreadsheet's Fetch categories button remain manual actions.

## Supplier stock and your stock

Each successful result records availability, available quantity when reported, and when ICit2 checked the page. The app reads product offer metadata, product microdata, and explicitly labeled inventory fields. Supplier quantities are reported values, not a guarantee of current ordering availability. Missing/ambiguous quantities display **quantity not reported**, distinct from a reported zero. Differing offers are not summed, and price breaks/minimum order quantities are not treated as inventory. Saved HTML imports reflect the contents of that saved page.

Supplier quantities never change the quantity you own, your approximate stock level, or BOM deductions. A refresh saves the latest supplier metadata alongside the component. To use newly fetched names, categories, specifications, or links in your library, open **component → Supplier → Use fetched details in this draft**, review, and save. Location, notes, owned stock, and local attachments remain your inventory data.

If a refresh fails, the previous successful result remains with its original timestamp and a failed-attempt message. Opening the inventory offline displays saved results. A changed part number/source hides a cache belonging to the previous identity. Browser CORS rules or supplier protection may block fetching; try the desktop app or manual saved-HTML import. Refresh does not bypass supplier access controls.

The encrypted `.icit` file and readable JSON exports contain the cached snapshots for all fetched providers. CSV/Excel add separate provider availability, quantity, check-time, and error columns. Startup preferences are local to the device and are not synced. Supplier data shares the component's revision, so concurrent component updates on two devices still use the existing conflict-review process.

Extraction uses the supplier's published [availability](https://schema.org/availability) and [inventory level](https://schema.org/inventoryLevel) fields when present. Supported extraction paths are best effort; live supplier page formats can change.
