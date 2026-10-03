# Verification

Verified locally on 2026-10-03 (Linux x86_64):

- **20 core/integration tests** in seven test files passed. These include actual SQLite round trips, authenticated-encryption failures, revision conflicts, spreadsheet imports, safe-link handling, native backups/overwrite protection, and Git sync against an isolated local bare repository.
- **5 browser workflow tests** passed in Chromium. Covered offline reopening with the network disabled, encrypted file exchange across isolated browser contexts, conflict choices, supplier HTML drafts, credential changes, single-tab recovery protection, attachments, stock edits, import, and responsive layout.
- **Desktop smoke test** passed for the production build and the packaged Linux binary. Verified an isolated renderer, vault creation, encrypted file saving, autosave, encrypted backups, external-change refusal, recovery export, and locking.
- The packaged binary was also tested under the `mrchaos` user with Chromium sandboxing enabled, and the regular `start.sh` launcher started successfully.
- **Linux packaging** completed to `release/ICit2-linux-x64/`.
- **npm audit:** zero reported vulnerabilities at verification time.
- A **live LCSC NE555DR page** yielded the manufacturer part number, LCSC number, package, attributes, image URL, and datasheet URL. A real **KiCad 0603 resistor footprint** downloaded successfully. These checks do not guarantee future supplier availability or complete extraction for other pages.

The user's actual LCSC example spreadsheet was not attached during implementation. Header mapping was tested with a generated XLSX file and representative LCSC CSV headers; the import UI supports manual mapping for different exports.

Windows/macOS packages and phone-specific install flows have not been tested on native devices. Phone layout was checked at a 390-pixel browser viewport. Desktop automated tests require an available display, including a virtual X display; root-only test runs disable Chromium sandboxing for the test process, while the application launcher preserves it.
