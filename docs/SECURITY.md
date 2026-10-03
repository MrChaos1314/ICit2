# Storage and security boundaries

ICit2 encrypts the entire SQLite database before writing to disk or browser recovery storage. It does not upload inventories to any service. The username and password unlock the database locally; there is no web-access authentication.

- Web Crypto provides PBKDF2-HMAC-SHA-256 and AES-256-GCM. Keys are nonextractable and remain in memory for the unlocked session. Wrong credentials, altered ciphertext, and altered authenticated headers fail decryption.
- SQLite runs in WebAssembly in memory. The desktop native process sees encrypted inventory bytes; the UI process handles unlocked content. Browser IndexedDB stores only ciphertext, a chosen filename, and a save timestamp. Local storage holds only the inactivity-lock setting.
- Desktop saves use a temporary file, fsync, a previous encrypted backup, and rename. The app compares the file’s hash to the one it opened/saved and refuses to overwrite a changed file. File and backup permissions are `0600` where supported. There is no distributed file lock; avoid simultaneous writers to the same synced path.
- A failed external-file save does not remove the encrypted local recovery copy. Export it under a new filename and merge the changed file. Save status/errors should be addressed before sharing.
- Locking drops UI state and key references and closes SQLite. JavaScript/WebAssembly garbage collection does not promise immediate forensic memory erasure. Encryption at rest does not protect data from malware, an administrator/debugger inspecting an unlocked process, screenshots, or a compromised operating system.
- Browser storage can be deleted or evicted. Keep exported files and backups. Losing both credentials and all usable backups is unrecoverable.
- The desktop renderer uses sandboxing, context isolation, no Node integration, a Content Security Policy, permission denial, blocked navigation, and a small IPC API validated against the main frame. Production assets are served through an in-process secure custom protocol, with no listening HTTP service.
- Supplier HTML is parsed as inert markup; scripts are never executed. The UI renders extracted text through React. External links accept HTTP(S) only. Native downloads accept HTTPS only, reject local/private network addresses, validate the actual DNS-resolved address on each redirect, and impose time and byte limits. Product fetches are restricted to supported supplier domains.
- Fetched files are stored as data and downloaded on request; they are not executed. Image previews accept supported raster MIME types. Do not assume supplier documents or CAD files are independently verified.
- CSV/Excel exports escape leading formula-control characters. Plain exports and downloaded attachments are unencrypted by explicit choice and outside vault protection.

Git history, `.bak` files, other exported copies, and deleted records can retain old data. Changing credentials only re-encrypts the current copy; it does not revoke access to old history. Sharing an encrypted vault and its credentials grants access to the whole inventory. There is no multiuser permission system or per-recipient revocation.

This is a custom encryption envelope built on standard primitives, not an independently audited security product. Format details are in [FORMAT.md](FORMAT.md). Implementation references: [Web Crypto key derivation](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveKey), [Electron security](https://www.electronjs.org/docs/latest/tutorial/security), and [sql.js](https://github.com/sql-js/sql.js).
