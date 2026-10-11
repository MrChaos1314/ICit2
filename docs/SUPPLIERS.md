# Supplier updates

[Supplier update screenshot](supplier-updates.png)

Use **Supplier updates** at the top of the inventory, choose a provider, then click **Refresh all**. The batch covers the whole inventory, including components outside the current search/category filter. Each component also has a manual Refresh button. Stop refresh cancels remaining work; locking the inventory also cancels it. An already-started native HTTP request may finish, but its late result is ignored after cancellation.

Provider choices are **Each component's supplier**, **LCSC**, **Mouser**, and **DigiKey**. An explicit provider uses only that provider's configured product links. LCSC can resolve a saved `C` part number directly. For Mouser or DigiKey, add the provider's product URL in component Details, or a Product link under Files & CAD. Cross-provider lookup verifies the manufacturer part number; provider-specific SKUs are only compared within the same supplier. A missing link, mismatched part, or inaccessible page is reported instead of silently selecting another product.

## Manual by default

**Refresh once when I open this inventory** starts **off**. If you enable it, one refresh runs after each inventory unlock, using the selected provider. Enabling the checkbox itself does not fetch. Preferences are saved in the encrypted inventory and restored on every device that opens its shared copy. A preference change or reviewed merge takes effect for the next unlock; it does not start a request immediately. Switching providers, opening a component, editing stock, importing a spreadsheet, and saving a vault do not trigger a supplier refresh. There is no scheduled polling or automatic retry. Explicit supplier-link imports and the spreadsheet's Fetch categories button remain manual actions.

## Supplier stock and your stock

Each successful result records availability, available quantity when reported, and when ICit2 checked the page. The app reads product offer metadata, product microdata, and explicitly labeled inventory fields. Supplier quantities are reported values, not a guarantee of current ordering availability. Missing/ambiguous quantities display **quantity not reported**, distinct from a reported zero. Differing offers are not summed, and price breaks/minimum order quantities are not treated as inventory. Saved HTML imports reflect the contents of that saved page.

Supplier quantities never change the quantity you own, your approximate stock level, or BOM deductions. A refresh saves the latest supplier metadata alongside the component. To use newly fetched names, specifications, or links in your library, open **component → Supplier → Use fetched details in this draft**, review, and save. Location, notes, owned stock, and local attachments remain your inventory data.

## Categories during refresh

Refresh applies a recognized supplier category to the library immediately, including an open editor that has not changed the category. The original taxonomy remains in the **Supplier category** attribute. It uses the page already fetched for stock: there is no extra category request, and classification is a short local rule lookup. Supplier-assigned categories can be updated on later manual refreshes. Unknown categories and failed requests never replace a known library category.

Choosing a category in the editor/import preview, applying a preset, or importing an explicit library category marks it as manual; refresh preserves it, even if it is Other. **Use fetched details in this draft** explicitly adopts the supplier category again. Older inventories lack category-source tracking, so their categories are eligible for refresh until chosen manually in this version. Supplier taxonomy attributes still update even when the library category is manual.

## Product images

Product-link imports, saved-HTML imports, and supplier refresh download the primary image exposed in product metadata. JSON-LD image strings/objects, product microdata, Open Graph, and Twitter image metadata are supported. Explicit missing-image placeholders are ignored. The spreadsheet's **Fetch categories** action remains category-only; after importing, use **Supplier updates → Refresh all** to retrieve images.

The image is embedded inside the encrypted `.icit` file. Library thumbnails and **Files & CAD** previews use these local bytes, with no requests just for viewing a component or reopening the inventory. URL-import images remain pending until **Save component**, and can be removed from the draft. Manual photos are kept and preferred as thumbnails, including photos added after a supplier image. Later refreshes replace that provider's downloaded image; identical bytes reuse the same attachment ID across refreshes and components. Removed/replaced bytes remain in the vault for merge compatibility, as with other attachments.

PNG, JPEG, WebP, GIF, and AVIF are supported, up to 20 MB per image. Downloads are checked by signature and decoded before saving in the app; HTML access-denied pages are rejected. Images use the same HTTPS download restrictions as other files. Browser CORS rules and supplier/CDN protection may block them; the desktop app or attaching a downloaded photo locally are alternatives. A missing or failed image never discards successful supplier stock/category data or an existing image. Image download errors participate in **Accept warning** and **Available later**. A future manual refresh tries again. The Supplier tab links to the image source.

## Accept or postpone warnings

Supplier updates and the component's Supplier tab offer **Accept warning**, or **Expected availability date → Available later**, for unavailable/limited/unknown stock, an unreported quantity, and fetch errors. Supplier preferences save immediately. For your own low stock, open **component → Stock**, use the same controls, then **Save component**. Both exact counts and approximate low levels are supported. **Show warning again** clears an acknowledgment or future date.

Preferences are inside the encrypted component record and travel with `.icit` exports and merges. The current quantity and supplier availability remain visible. Accepting a warning hides its prominent message; the details remain expandable. Accepted or postponed owned-stock warnings are removed from **Needs restock**, its count, and the warning badge. These controls do not change stock or permit BOM deductions when there is a shortage.

An acknowledgment applies to the current conditions. Rechecking the same result keeps it accepted; changed stock, supplier availability/quantity, source identity, or fetch errors can create a new warning. Recovery clears the old acknowledgment so a later recurrence warns again. A future date pauses the same warning until that date in the device's local calendar, with an update at midnight or when returning to the app. Date expiry does not fetch supplier data or add inventory; check the actual availability or quantity manually.

If a refresh fails, the previous successful result remains with its original timestamp and a failed-attempt message. Opening the inventory offline displays saved results. A changed part number/source hides a cache belonging to the previous identity. Browser CORS rules or supplier protection may block fetching; try the desktop app or manual saved-HTML import. Refresh does not bypass supplier access controls.

The encrypted `.icit` file and readable JSON exports contain the cached snapshots for all fetched providers. CSV/Excel add separate provider availability, quantity, check-time, and error columns. Startup preferences are included in the encrypted file and readable JSON and use the inventory preference record for merge conflict review. Supplier data shares the component's revision, so concurrent component updates on two devices still use the existing conflict-review process.

Extraction uses the supplier's published [availability](https://schema.org/availability) and [inventory level](https://schema.org/inventoryLevel) fields when present. Supported extraction paths are best effort; live supplier page formats can change.
