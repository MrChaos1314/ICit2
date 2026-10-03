# ICit2

**I see it, too.** A local electronics inventory for ICs, MCUs, SMD parts, and the files that belong with them. Desktop app + offline browser app. No account, hosted database, or application server.

## Start on this machine

As your regular desktop user:

```sh
cd /home/mrchaos/ICit2
./start.sh
```

The launcher prefers the standalone Linux build in `release/ICit2-linux-x64/`. It otherwise uses the installed Electron runtime and `dist/` app. Do not run the desktop app as root.

An `ICit2.desktop` launcher is also provided in the project folder. The packaged Linux application requires no Node.js installation to run.

Create an inventory with a username and a password of at least 12 characters, or open an existing `.icit` file. These are **file encryption credentials**, not a web login. Both are needed to unlock the file. There is no password reset. Example components are optional and clearly marked as examples.

Use **Sync & export → Export encrypted .icit file** to choose your inventory file. Desktop ICit2 then saves committed edits to that file automatically and keeps a previous encrypted `.bak` copy. Until you save a file, the app keeps only an encrypted recovery copy on this device. The browser version always requires an explicit export to update your shared file.

## Included

- Component create/edit/delete, categories, manufacturer/supplier part numbers, package, tags, notes, and arbitrary attributes.
- **Resources at a glance:** distinct icons show available images, datasheets, footprints, symbols, schematics, 3D models, CAD resources, product pages, reference links, and other files. Hover for embedded-file/web-link counts; click to preview a local file or open Files & CAD for links. Icons remain visible on small screens. Storage locations are no longer part of the interface, search, or spreadsheet exports; old location columns are ignored during import.
- **Multi-select stock:** use row checkboxes or the header checkbox to select all current search/filter matches (including rows not yet shown). **Mark out of stock** previews the chosen parts, then sets exact quantities to 0 and approximate levels to Empty in one batch. Component details, files, and supplier stock are retained. Selections clear when you change searches, categories, stock filters, or lock the vault; sorting preserves them.
- Exact quantities with +/- controls and a low-stock threshold, or **Unknown / Empty / A few / Low / Medium / Plenty**. Approximate stock is never converted into a made-up count.
- **Count confidence:** distinguish verified, estimated, and unverified quantities. **Component → Stock → Confirm physical check** records the check date and observed stock, with an editable recheck interval (default 90 days). Quantity changes mark the count unverified while preserving the last physical check. **Check physical stock** offers a component checklist with individually saved counts or approximate levels.
- **Accept warning** or set an **Expected availability date → Available later** for supplier availability/fetch warnings and your own low-stock reminders. Preferences travel with the encrypted inventory. Accepted/paused stock reminders are excluded from Needs restock; dates reactivate them locally without fetching. Changed conditions can warn again. Use the component's Stock tab for your stock, and Supplier updates or its Supplier tab for supplier warnings.
- Fuzzy search over part names, numbers, manufacturers, ratings, tags, and KiCad references.
- Built-in presets for MCUs, general ICs, resistors, capacitors, TVS diodes, and transistors. Save your own presets from a component’s Attributes tab.
- Editable explanations beside electrical attributes, including clamping and standoff voltage.
- XLSX, XLS, and CSV imports with worksheet/header selection, column mapping, preview, row selection, and duplicate handling. Unmapped columns become searchable attributes, except retired location columns. Sample: [`examples/lcsc-example.csv`](examples/lcsc-example.csv).
- **Repeat-order protection:** import history travels in the encrypted inventory. Previously imported rows are blocked even if a file is renamed, reordered, or re-exported with equivalent contents. Partial imports can be completed without adding earlier rows again. Add an order reference to recognize later exports with changed quantities. A genuinely separate purchase with identical contents requires a new reference and explicit confirmation. **Import → Import history** shows recorded imports. Adding stock is blocked when several existing records match; clean up duplicates or keep that purchase separate.
- **Older orders:** use **Remember as already imported** in the preview to register selected rows without changing stock. Import history cannot reconstruct purchases made before this feature; existing part matches are flagged, and adding their quantities requires review. Sync your latest vault before importing on another device: isolated offline copies cannot know about one another's new imports until merged.
- **Clear a mistaken import block:** choose **Review matching history** from the duplicate warning, or open **Import → Import history**. Select **Remove from history** on the relevant record and confirm. Components and owned stock stay unchanged; **Back to spreadsheet** keeps your preview and edits. To add the purchase, review the selected rows and click **Add quantities to existing stock**. This directly adds their quantities to matching components and creates new parts; you do not need to mark the order as already imported. The default **Skip duplicates** choice is explained when it would import nothing. Other matching history records still protect their rows. Removal is saved in the encrypted inventory and follows its normal merge process, so merging an older copy does not restore the removed record.
- **Duplicate cleanup:** review groups sharing manufacturer or supplier part numbers, choose the record to keep, and preview the resulting stock. Default is to keep one count, so duplicated orders are not summed. Adding separate physical quantities requires confirmation; approximate levels are never summed. Links, local files, attributes, notes, and supplier references are combined. Conflicting descriptive fields remain in attributes. Saved BOM selections follow the retained record; build receipts keep their original history.
- **Project BOMs:** import KiCad/Altium/other CSV, TSV, Excel exports or KiCad XML netlists, review ranked inventory matches, and deduct stock for a chosen number of builds. Missing parts, ambiguous identifiers, package differences, repeated designators, DNP lines, shortages, and approximate stock have explicit review steps. Reuse saved projects and view build receipts inside the same encrypted vault. See [`docs/BOM.md`](docs/BOM.md).
- LCSC, Mouser, and DigiKey URL extraction into an **editable draft**, including suggested categories from metadata, specification tables, and breadcrumbs. The original supplier category path stays in an editable attribute. Saved-HTML import is the fallback for supplier protection and browser CORS restrictions. Supplier inventory never becomes your owned quantity.
- **Fetch categories for selected rows** in the spreadsheet preview: LCSC part numbers resolve directly; Mouser/DigiKey require a mapped product URL. Part numbers are checked before applying fetched categories. Failures stay visible per row; categories can also be changed manually. UTF-8 CSV handles `€`, `µ`, and other symbols. [`examples/lcsc-order-layout.csv`](examples/lcsc-order-layout.csv) reproduces the supplied export's headers with fictional data.
- **Supplier updates → Refresh all:** manually renew supplier data for the whole inventory, using each part's supplier or a selected LCSC/Mouser/DigiKey provider. Availability, available quantity, last successful check, and failed attempts are saved separately from owned stock. Refresh also applies supplier categories unless you selected a category manually, using the same fetched page. The component's **Supplier** tab shows other fetched details and lets you apply them to an editable draft. See [`docs/SUPPLIERS.md`](docs/SUPPLIERS.md).
- **Bulk category and resource refresh:** use the reload icons beside **CATEGORY / PACKAGE** and **RESOURCES** in the table header, or beside the file count in **Files & links**. Phone layouts have **Categories** and **Resources** buttons below the filters. Choose selected components, the current search/filter results (including rows not yet displayed), or the entire inventory. Category refresh keeps manual choices unless replacement is selected. Resource refresh downloads supplier images and local PDF datasheets plus KiCad footprints and their referenced STEP models. Each resource type can be turned off; nearest KiCad suggestions require opting in and remain labeled for review. Exact/saved library matches are the default. No bulk fetch starts automatically; Stop or closing the window cancels remaining work. Completed files stay available offline, unchanged downloads reuse their content IDs, and failures appear per component.
- **Collapsible sidebar:** click **My workbench**, **Categories**, or **Library tools** to fold that group. The setting is remembered on this device; storage locking remains accessible. The menu and logo keep their width when scrolling becomes unnecessary. The circuit-eye logo, with a small “2” pupil highlight, is shared by the app, browser icon, and installed app icons. Regenerate PNG icons from `public/icon.svg` with `CHROMIUM_PATH=/usr/bin/chromium npm run icons`.
- **Dark mode:** use the moon/sun button in the top bar or on the lock screen. Light is the default; your choice stays on this device, works offline, and applies before the app loads. Open browser tabs share the appearance setting. Inventory, forms, dialogs, resource badges, and 3D preview backgrounds follow the theme; pictures, PDFs, and KiCad drawing colors stay original. Appearance settings do not change the encrypted inventory.
- **Optional refresh on opening an inventory**, default **off**, configured in Supplier updates. This is a device setting and runs once after unlocking when enabled. There is no timer, automatic retry, or refresh triggered by editing parts or choosing a provider.
- Local images, datasheets, footprints, symbols, schematics, STEP/STL/other models, and arbitrary attachments; linked URLs as well as embedded file bytes.
- **Supplier images:** product-link/saved-HTML imports and supplier refresh download the primary product picture into the encrypted inventory. Thumbnails and Files & CAD previews work offline; your own photos remain preferred. Identical pictures share stored bytes, and failed downloads preserve the previous picture with an acknowledgeable warning. Existing components get images with **Supplier updates → Refresh all**. Startup fetching remains off by default.
- **Media viewer:** click a component thumbnail or use **Files & CAD**. Previous/next arrows, ←/→ keys, and a file selector switch between local images, SVG/PDF exports, KiCad footprints/symbols/schematics, and rotatable STEP/STL/OBJ models. Preview new attachments before saving.
- **KiCad matching:** in **Files & CAD → Matching footprints & 3D models**, review offline suggestions, then **Fetch footprint + 3D models**. Downloaded resources travel inside the encrypted inventory. **1:1 library match** means the part name exactly matches a unique KiCad symbol/footprint association without a known package conflict; **Nearest match** covers package-based or ambiguous suggestions. You can independently mark each footprint/model **1:1 — checked against datasheet** after verifying it. Labels appear in the library, file list, and viewer. See [`docs/KICAD.md`](docs/KICAD.md).
- CSV, Excel, and JSON exports for other tools, plus the complete encrypted `.icit` export for sharing and backup.
- Revision-aware merge of two copies of the same inventory, including deletions, presets, BOM projects, and build receipts. Divergent changes require an explicit choice; quantities are never silently summed.
- Desktop Git status, inventory-only commits, push, fast-forward pull, and fetch-an-incoming-copy. Uses the system Git client and existing credentials. See [`docs/SYNC.md`](docs/SYNC.md).
- Manual and inactivity locking, credential changes, authenticated encryption, and encrypted browser recovery storage.

## Media previews

The viewer uses embedded attachments, so previews travel with the encrypted inventory and work offline. Attach a file or explicitly download its URL into the vault to make it available; opening the viewer does not fetch remote resources. Use the eye button beside an attachment to jump to it. Arrows wrap around the file list; selecting files, zooming, and rotating do not change inventory data.

- **Images:** PNG, JPEG, WebP, GIF, AVIF, BMP, and SVG, with fit/zoom controls. SVG files render as images.
- **KiCad 6+ geometry:** `.kicad_mod` footprints, `.kicad_sym` symbol libraries with symbol/unit selection, and `.kicad_sch` sheets with embedded symbols. Includes common outlines, pads, drill holes, pins, wires, labels, and junctions. This is a quick geometry preview: lettering, pin decorations, rounded/custom pads and slotted holes may differ from KiCad. Omitted supported-file objects and missing symbol definitions are reported. Hierarchical child sheets are not loaded. Use an SVG/PDF export for a complete rendered drawing and verify the original before fabrication.
- **PDF:** local canvas rendering and previous/next page controls. Password-protected PDFs can be downloaded for an external reader.
- **3D:** STEP/STP, STL, OBJ, IGES/IGS, and BREP surfaces. Drag to orbit, scroll/pinch to zoom, and right-drag to pan; Reset 3D view fits the model. OBJ material/texture dependencies are not fetched. WebGL is required for 3D display.
- **Other formats:** original downloads remain available. Export Altium/legacy schematics to SVG or PDF, and unsupported 3D formats to STEP/STL/OBJ for previews.

Limits: 20 MB per attachment, 8 MB for the KiCad parser, 20,000 drawing objects, and 2 million converted 3D vertices. CAD conversion runs in a disposable worker with a 45-second timeout; switching files or closing/locking terminates it. PDF/3D code loads when used, and its bundled assets are included in the offline cache. No preview service receives file contents. Dependency notices are in [`public/licenses/README.txt`](public/licenses/README.txt); rendering uses [Three.js](https://threejs.org/), [occt-import-js](https://github.com/kovacsv/occt-import-js), and [PDF.js](https://mozilla.github.io/pdf.js/). The KiCad parser follows the [published S-expression format](https://dev-docs.kicad.org/en/file-formats/sexpr-intro/).

## Build and develop

Requires **Node.js 22.13+** and npm. Git is optional for inventory sync.

```sh
npm ci
npm run build
npm start              # desktop, using the production build
npm run dev:desktop    # desktop with hot reload
npm run dev            # browser development, http://127.0.0.1:5173
```

If your npm configuration blocks dependency install scripts, run `node node_modules/electron/install.js` after installation to download the Electron runtime. SheetJS 0.20.3 is vendored from its official distribution; see [`vendor/README.md`](vendor/README.md).

```sh
npm run dist:linux     # standalone folder under release/
npm run dist          # package for the current operating system
```

Packaging uses Electron Packager and preserves Electron’s sandbox. Windows and macOS builds should be built/tested on those systems; installers, signing, and notarization are not configured. The Linux package is a runnable folder, not an AppImage or system installer.

## Offline browser use

```sh
npm run build
npm run preview       # http://127.0.0.1:4173
```

Open once online; the production service worker caches the complete application and SQLite runtime. After it is ready, the same URL works offline, even when the preview command is stopped. Where supported, install the app using your browser’s install/add-to-home-screen action. Development mode does not install the offline cache.

`dist/` is also a self-contained static website you can serve from HTTPS for an initial installation on another device. There is no backend or inventory upload. Mobile browsers require that initial HTTPS delivery; a remote plain-HTTP LAN URL does not provide the secure context required for encryption and service workers. A desktop file is opened by the desktop app; double-clicking `dist/index.html` in a browser is not supported. Browsers can evict local storage, so export your `.icit` file regularly. Native desktop use needs no HTTP server at all.

## Verification

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
# Or use an installed browser:
CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e
```

Core tests cover authenticated encryption, wrong credentials, tampering, SQLite/attachment round trips, imports, fuzzy search, merge ancestry and deletion conflicts, safe URLs, and native file overwrite detection. Browser tests exercise creation, editing, stock, imports, export, locking, offline recovery, and phone layout. Desktop smoke testing uses `npm run test:desktop` with a working display (a virtual X display is fine).

See [verification results](docs/VERIFICATION.md) and the [workbench screenshot](docs/workbench.png).

## File format and practical limits

The shareable file is **SQLite wrapped in authenticated AES-256-GCM encryption**, not a SQLCipher database. SQLite is decrypted in memory only. Every attachment, preset, and record is inside that one encrypted file. See [`docs/FORMAT.md`](docs/FORMAT.md) and [`docs/SECURITY.md`](docs/SECURITY.md).

Maximum vault size: **200 MB**; per attachment: **20 MB**; inventory spreadsheet import: **20 MB / 20,000 rows**; project BOM import: **20 MB / 2,000 lines**. This implementation exports and encrypts the full SQLite image when saving; large model libraries increase memory use and save time. Use URLs for very large assets. Removed attachment bytes remain in the vault to preserve compatibility with older copies; delete sensitive data by creating a fresh inventory instead of assuming removal securely erases history.

Version 0.2 opens existing 0.1 inventories. Update all devices to 0.2 before sharing a vault with BOM projects or build history: 0.1 cannot read the new record types.

Version 0.5 opens older inventories and adds import-history records. Use 0.5 or newer on **every device** sharing a vault after importing/registering an order: earlier versions cannot read the new record kind. CSV/XLSX exports report count confidence and check dates; `.icit` preserves the full history and duplicate-import protection.

Supplier extraction is best effort and does not bypass access controls, CAPTCHA, or logins. Supplier-specific APIs requiring credentials and EasyEDA-to-KiCad conversion are not implemented. Models and schematics can be attached, downloaded, and exported; the app previews supported 3D formats but does not edit schematics. KiCad downloads confirm a library file exists, not that it fits an electrical design.

The application source is versioned in its own Git repository. Actual inventory files and local build outputs are ignored there. No GitHub remote or public deployment is created by the app setup.
