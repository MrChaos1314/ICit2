# ICit2

**I see it, too.**

ICit2 keeps track of your ICs, MCUs, SMD components, and the files that belong with them. It is for those moments when you know you bought a part, but cannot remember whether you still have any left—or which datasheet goes with it.

Sometimes you know you have exactly 12 chips. Sometimes you have a bag of resistors and “Plenty” is as accurate as you need to be. Both work here.

Your inventory lives in one `.icit` file, including its pictures, datasheets, and CAD files. Password protection is on by default and can be changed for each file. You can use it in the desktop app or the offline browser app and take that file between devices. There is no ICit2 account to create and no hosted database to maintain.

![ICit2 inventory showing four example components, exact and approximate stock, categories, and a footprint resource](docs/screenshots/inventory-light.png)

_The main library puts your parts, stock levels, and available files in one view. These screenshots use demo components and sample files._

<details>
<summary>See the same inventory in dark mode</summary>

![The same four-component inventory in dark mode, with the theme button beside Local storage](docs/screenshots/inventory-dark.png)

_Use the sun/moon button beside Local storage to switch themes._

</details>

## What you can do

- **Keep counts that make sense to you.** Use an exact quantity or choose Unknown, Empty, A few, Low, Medium, or Plenty. Record physical checks, set low-stock reminders, and select several parts to mark them out of stock together.
- **Spend less time entering parts.** Import CSV or Excel orders, start from a preset, or paste an LCSC, Mouser, or DigiKey product link. Review and edit fetched information before saving it.
- **Find the part again.** Search names, part numbers, packages, ratings, and tags with fuzzy matching. Add your own attributes and explanations for specifications you keep having to look up.
- **See component values at a glance.** The inventory's Value column shows resistance, capacitance, and inductance, including on phones. Saved attributes take priority; otherwise, ICit2 reads an unambiguous value with units from the part's name or description. Set a Resistance, Capacitance, Inductance, or Value attribute to supply or correct it. Missing or ambiguous values show a dash; viewing them never changes the inventory or fetches supplier data.
- **Keep the useful files together.** Attach images, datasheets, footprints, symbols, schematics, and 3D models, or save their web links. Resource icons show what each part has available.
- **Use a project BOM to update stock.** Import a bill of materials, review the suggested matches, and deduct the parts used for a build.
- **Compare inventories for a shared project.** Open another inventory in **Library tools → Compare inventories**. Only protected files need credentials. See parts and stocks side by side, then check a saved project against each inventory. [Comparison guide](docs/COMPARISON.md).
- **Take your inventory with you.** Export the complete file, share it through Git or another file-sync tool, and review conflicting edits when two copies have changed.

There is also a dark mode button on the top bar and lock screen. Sidebar sections can be folded away. Your theme, sidebar layout, inactivity-lock duration, and supplier-refresh settings are saved in the inventory and travel with it between devices. The lock screen uses the last local theme until you unlock an inventory.

![Stock tab for an example NE555 timer with A few selected, plus warning and physical-count controls](docs/screenshots/component-stock.png)

_Open a component's Stock tab to choose an exact count or a level. Low-stock warnings can be accepted or postponed here too._

## Get it running

### Desktop

[Download the Linux or Windows application](https://github.com/MrChaos1314/ICit2/releases/latest). Windows has a setup installer; Linux has a Debian/Ubuntu package and an archive with a user installer. Both add ICit2 to your application menu. These builds are for Intel/AMD x64 PCs and do not require Node.js. See [installation and update instructions](docs/INSTALL.md), including how to move your inventory to another device.

If the Linux build is already prepared, run this from the project folder as your regular desktop user:

```sh
./start.sh
```

The launcher prefers `release/ICit2-linux-x64/ICit2`. That packaged app does not need Node.js installed. On Linux, run `npm run shortcut` to generate an executable `ICit2.desktop` in the project folder. Run it again after moving the checkout. The installer uses the same launcher template for the application menu.

To build from source, install **Node.js 22.13 or newer** and npm, then run:

```sh
npm ci
npm run build
npm start
```

If your npm setup blocks dependency install scripts, run `node node_modules/electron/install.js` after `npm ci` to install the Electron runtime. Launch the app as your normal user; the desktop launcher refuses to run as root.

### Your first inventory

New inventories use a username and a password of at least 12 characters by default. Keep both credentials because there is no password reset. To start without a password, uncheck **Protect this inventory with a password**. You can include four clearly marked example components to try things out.

Choose **Sync & export** and export the complete `.icit` file. The button shows whether the file is encrypted. On desktop the first save sets the working file. Edits update it automatically and keep a `.bak` copy. Once a file is open, **Export** writes a copy and keeps autosave on the working file. **Save as…** changes the working file for the current session. The startup path stays unchanged.

In the component editor, **Ctrl+S** (or **Cmd+S**) submits the draft. Outside dialogs it saves the inventory. **Ctrl+K** (or **Cmd+K**) focuses the library search when the library is active.

ICit2 keeps a recovery copy on this device using the same protection as the inventory. In the browser, **Local inventories** lets you switch between saved inventories on the opening screen. Opening a differing file with the same inventory ID asks for confirmation before replacing its recovery copy. Cancel and download the saved copy first if you need to compare or merge them. Export explicitly whenever you want to update the file you share or back up. Browser storage can be cleared or evicted, so keep an exported copy too.

On the desktop start screen, choose your saved `.icit` file and enable **Open this file automatically on this device**. ICit2 selects the latest copy at startup. Enter the credentials for a protected file or choose **Open without password** for an unencrypted one. Edits save back to the selected file. This also works with a local Nextcloud folder. Configure the path separately on each computer. No username or password is stored. To disable it, uncheck the option or choose **Forget startup file**.

New installations have no startup file selected. Your file path and inventory are not included in GitHub downloads or shared with other users of the application.

If the startup file is unavailable, ICit2 shows the problem and offers local recovery without creating a replacement in the sync folder. When a selected file differs from local recovery, the desktop app preserves the recovery bytes in its profile's `startup-recovery` folder before opening the file. The app displays that backup path so you can merge it if needed. These backups keep their original protection until you remove them yourself.

### Change password protection

Open **Sync & export → Security → Remove password**. Check the displayed destination, enter your current username and password, and choose **Remove password and save**. The desktop app updates the open file and local recovery. If only local recovery is open, including in the browser, export the updated `.icit` separately.

Anyone with the unencrypted file can read its full contents, including attachments and history. Use ICit2 0.18 or newer on each device. To protect it again, enter a new username and password under **Security** and choose **Enable password protection**. Older copies and sync history retain their original protection.

## Adding parts and purchase orders

Use **Add component** for a single part. Presets cover common component types, and you can save your own from the **Attributes** tab. A product link can fill in the part number, package, category, picture, and datasheet link when the supplier page provides them.

For an order spreadsheet, choose **Import**, check the column mapping, and review the selected rows. CSV, XLS, and XLSX are supported. The [LCSC example](examples/lcsc-order-layout.csv) uses an order-export layout with fictional parts.

![LCSC spreadsheet preview with editable component names, categories, and owned quantities before import](docs/screenshots/order-import.png)

_After Preview import, check the selected rows and adjust their categories and quantities before adding them to your inventory._

Import history helps stop the same order from being added twice, even if the file is renamed or its rows are rearranged. Review large sheets using the page selector. Edits and individual selections persist across pages. **Select all** and import apply to the entire sheet. **Skip duplicates** leaves skipped lines available, including repeated parts in the same order. For a separate purchase with identical contents, use a new order reference and confirm it is a new order. To finish a partial delivery, enter that same reference again and leave the new-purchase box unchecked. **Remember as already imported** registers an older order without changing stock.

If a file is blocked by mistake, open **Import → Import history** or **Review matching history** from the warning. Remove the relevant history record, return to the preview, and choose **Add quantities to existing stock** after checking the rows. Removing history does not undo quantities already in your inventory.

For duplicate component records, **Duplicate cleanup** lets you review and combine them while keeping their files and links. You choose how to handle the stock.

## Supplier information and files

**Supplier updates → Refresh all** checks availability, reported supplier quantities, categories, and product images. Your owned quantity stays separate. Fetching is manual by default; **Refresh once when I open this inventory** is an optional setting that starts off.

The reload icons beside **CATEGORY / PACKAGE** and **RESOURCES** refresh selected parts, the current search results, or the whole inventory. Resource refresh can download supplier pictures and PDF datasheets, plus matching KiCad footprints and their referenced STEP models. Manually chosen categories are kept unless you explicitly allow replacement. You can accept stock and supplier warnings or postpone them until an expected availability date.

Supplier fetching will not work for every page. Sites can block requests, change their layout, or restrict browser access. The desktop app or a saved HTML page can help when browser fetching fails; you can always enter the details yourself.

Open a thumbnail or resource icon to view a local file. Arrows move between pictures, PDFs, KiCad drawings, and supported 3D models. Embedded files work offline; a saved URL needs to be downloaded or attached first.

![Local KiCad QFN footprint shown in the media viewer with zoom controls and an Unverified compatibility label](docs/screenshots/footprint-preview.png)

_A footprint attached to the example RP2040, viewed locally. The Unverified label means its compatibility still needs checking._

KiCad suggestions are labeled **1:1 library match**, **Nearest match**, or **Unverified**. Check the actual part's datasheet before using a suggested footprint in a board. Footprints and models can be verified independently. Drawing previews show common geometry; use KiCad or an SVG/PDF export for the complete drawing. Altium documents can be attached, with SVG/PDF exports used for viewing.

See the [supplier guide](docs/SUPPLIERS.md), [KiCad matching guide](docs/KICAD.md), and [supported preview formats](docs/MEDIA.md) for the details.

## Taking parts for a project

Open **Project BOMs** and import a CSV, TSV, or Excel BOM from KiCad, Altium, or another CAD tool. KiCad XML netlists are supported too. Export a BOM first; native project and schematic files are not BOM imports.

ICit2 suggests inventory matches and flags missing parts, package differences, ambiguous matches, and shortages. Set the number of builds, review the before-and-after quantities, then apply the deduction. Simply importing or saving a BOM does not change stock.

![BOM review with an exact RP2040 match, an unresolved NE555 timer suggestion, and the deduction preview disabled](docs/screenshots/bom-matching.png)

_Here the RP2040 matches, but the example timer still needs a decision. Resolve or exclude that line before moving on to the stock deduction preview._

For an approximate quantity, either count the parts or confirm that you have enough and choose the remaining level yourself. “A few” never silently becomes a number.

Projects and build receipts stay in the inventory. The [BOM guide](docs/BOM.md) explains matching, exclusions, and deductions; there is also a [small example BOM](examples/kicad-bom-example.csv) for the example inventory.

## Sharing between devices

The `.icit` file contains the database, embedded attachments, presets, import history, project records, and preferences. Copy it to another device and enter its credentials if protected. CSV, Excel, and JSON exports are useful for other tools; use `.icit` for a complete backup or transfer.

Git is optional. The desktop app uses your installed Git client and existing credentials to commit, push, pull, or fetch a copy for review. Keep inventory data in a separate repository from the application source.

Pull and open the latest file before editing, then save, commit, and push before changing devices. If both copies were edited, use **Merge a copy** to review conflicts inside ICit2. Git cannot merge the binary file as text, and quantities are never automatically added together during a merge. Disconnected copies also cannot know about each other's new order imports until you sync them.

The [sync guide](docs/SYNC.md) covers setup and conflict recovery. Keep devices on the same current ICit2 version when sharing an inventory. Version 0.14 adds preferences to the file: older inventories adopt this device's settings the first time they are opened. After saving or exporting with 0.14, use 0.14 or newer on every device; older apps cannot open the new preference record.

## Using the browser version offline

After building the app:

```sh
npm run preview
```

Open `http://127.0.0.1:4173` and let the app finish caching. You can then reopen that same address offline, even after stopping the preview command. Where supported, use the browser's install or add-to-home-screen option.

To load it on another device, serve `dist/` over HTTPS for the initial visit. This serves the app files; your inventory stays on your device. A plain HTTP address on another machine does not provide the secure context needed for encryption and offline caching. Opening `dist/index.html` directly in a browser is not supported, and development mode does not create the offline cache.

The native desktop app needs no HTTP server.

## A few practical limits

SQLite runs in memory. Protected files use AES-256-GCM. The [format](docs/FORMAT.md) and [security notes](docs/SECURITY.md) explain both storage modes.

The limits are **200 MB per inventory** and **20 MB per attachment**. Inventory spreadsheets allow **20,000 rows**, and BOM imports **2,000 lines**, each within a 20 MB file. ICit2 checks the database size before committing changes. If a batch exceeds the limit, the entire batch rolls back and you can retry with smaller attachments. Saving serializes the whole database, so large model collections take more memory and time. URLs can be useful for larger resources.

Old revisions and unused attachment bytes are retained for merging. Removing something from the interface does not erase it from old copies, backups, or Git history. A fresh inventory is needed if you want to leave that retained history behind.

Release builds are checked on Linux and Windows, including installed application copies. Phone layouts have been checked in a browser viewport; macOS packages and phone installation flows still need testing. Supplier APIs requiring credentials and EasyEDA-to-KiCad conversion are not implemented.

## Working on ICit2

The app uses React and Vite, Electron for desktop access, and sql.js for SQLite. Local previews use Three.js, Open Cascade through occt-import-js, and PDF.js. See the [dependency notices](public/licenses/README.txt) and [vendored SheetJS notes](vendor/README.md).

```sh
npm run dev            # browser development at http://127.0.0.1:5173
npm run dev:desktop    # desktop development with hot reload
npm run dist:linux     # standalone Linux folder under release/
npm run dist:windows   # standalone Windows folder under release/
npm run dist          # package for the current operating system
npm run release:artifacts # installers for a previously packaged app, on Linux or Windows
```

The release workflow builds and tests x64 packages on Linux and Windows, then produces a Linux `.deb`, a Linux archive with `install.sh`, and a Windows NSIS installer. Pushing a `vVERSION` tag matching `package.json` publishes the downloads only after both platforms pass. Release notes must exist at `docs/releases/vVERSION.md`. Normal `main` builds produce workflow artifacts without publishing a release. Windows code signing and macOS notarization are not configured.

To run the checks:

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:desktop   # needs a working display, including a virtual X display
```

For an installed Chromium, use `CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e`. The [verification notes](docs/VERIFICATION.md) record what has actually been checked.

The circuit-eye icon lives in `public/icon.svg`. Run `CHROMIUM_PATH=/usr/bin/chromium npm run icons` to regenerate its PNG sizes after editing it. Application source is tracked in this repository; inventory files and generated builds are ignored.
