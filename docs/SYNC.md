# Sharing and Git sync

The unit of sync is the **`.icit` file**, including its embedded attachments. The workflow below uses a protected inventory. An unencrypted copy requires ICit2 0.18 or newer and remains readable in Git history even after enabling protection. Merging records preserves the open file’s protection. ICit2 does not need a hosted database or application account. A Git hosting provider still requires its own access for pull/push; the desktop app delegates that to your already-configured Git/SSH credentials.

Preferences are included too: theme, sidebar layout, inactivity locking, and supplier-refresh settings. Opening a shared file restores its preferences. Concurrent preference edits appear as **Inventory preferences** in merge review; choose the complete set to keep. Applying a merge updates the interface immediately but does not start a supplier refresh. Version 0.14 is required on every device once preferences have been saved into the inventory.

## Separate repositories

Keep application source in `ICit2/` and inventory data in a separate folder/repository. The source repository ignores inventory files to avoid committing private data accidentally.

For a new data repository:

```sh
mkdir -p ~/my-components
cd ~/my-components
git init -b main
printf '*.icit binary\n' > .gitattributes
printf '*.bak\n.*.tmp\n' > .gitignore
```

Save the inventory there with ICit2’s encrypted export, then:

```sh
git add .gitattributes .gitignore inventory.icit
git commit -m "Create encrypted component inventory"
# Add your existing remote and upstream using your preferred Git client.
```

For another device, clone your data repository and open its `.icit` file in ICit2. Use the same encryption credentials. No GitHub access token is stored in the app. Never store the vault password in the repository.

## Save destinations

On desktop the first save or export attaches a file to a new inventory. After that, exporting to a different file writes a snapshot and leaves autosave and Git operations on the original. **Save as…** switches both to the chosen file for this session. The startup setting is independent. Selecting the working file again checks the same on-disk version as autosave. Identical bytes leave the existing backup untouched.

The browser keeps a recovery copy per inventory. Use **Local inventories** on the opening screen to switch. A synced file and its exported copies share an inventory ID. If the bytes differ, cancel the replacement prompt to download local recovery before opening the other copy. If browser storage fills up, download your edits immediately, make space, then save again to update local recovery. Check that the warning clears before closing.

## Everyday workflow

1. Before editing on another device, pull with your Git client and open the resulting file in ICit2. Do not open a stale browser recovery copy when you want the newly pulled file.
2. Make changes. Desktop ICit2 saves committed edits to the open file. Browser ICit2 requires **Export encrypted .icit file**, followed by replacing the copy in your checkout.
3. Commit that file and push before switching devices.

Desktop **Sync & export → Git sync** provides:

- **Check repository:** local branch, upstream, and working-tree status.
- **Commit inventory:** stages and commits only the active inventory. Git treats the path literally, including brackets and non-ASCII characters. ICit2 refuses to commit when unrelated files are staged.
- **Push commits:** uses normal `git push`; never force-pushes. Other commits already on the branch are also part of a normal push.
- **Pull & lock:** permits only a clean tracked working tree and a fast-forward update. On success, the app locks and stores the newly pulled inventory for recovery. Reopen the disk file before continuing desktop autosave.
- **Fetch copy to merge:** downloads the upstream version of the active vault into the merge review flow without changing the working tree or local branch.

A remote must already be configured, with an upstream branch and working noninteractive credentials. Git commands time out after 60 seconds and never prompt for passwords inside ICit2.

## Both devices changed the file

The encrypted binary is not text-mergeable. The app merges decrypted **records**, not encrypted byte streams.

For copies from USB/cloud storage, open one copy, choose **Merge a copy**, select the other, and unlock it. Review concurrent changes and deletions, choose one complete version of each conflicting record, apply the merge, then export the result. Quantities are not summed automatically. Presets and attachments travel with the merge. If local revisions change during review, the app discards the old choices and refreshes the comparison. Review the new conflicts before applying it again.

For divergent Git branches, preserve both files first and perform the record merge before resolving Git’s binary conflict. Example for `inventory.icit` in an otherwise clean dedicated inventory repository:

```sh
git fetch
git show HEAD:inventory.icit > /tmp/icit2-local.icit
git show '@{u}:inventory.icit' > /tmp/icit2-incoming.icit
```

Open `/tmp/icit2-local.icit` in ICit2, merge `/tmp/icit2-incoming.icit`, review each conflict, and export the completed result to a **third file**, `/tmp/icit2-merged.icit`. Then lock ICit2 before Git changes the checkout:

```sh
# This may report a binary conflict; that is expected for divergent vault edits.
git merge --no-commit --no-ff '@{u}'
# Only continue after reviewing any other conflicted files in your Git client.
cp /tmp/icit2-merged.icit inventory.icit
git add inventory.icit
git commit -m "Merge reviewed ICit2 inventories"
git push
```

Do not blindly choose “ours” or “theirs” for the encrypted file: doing so can discard component edits. If the merge cannot be completed, use your Git client to abort it and retain both exported copies. The app intentionally does not make a repository-wide merge commit on your behalf. Remove temporary copies when you no longer need them; they are still encrypted but may hold an older password/history.

For shared cloud folders, external-change detection stops overwrites, but it cannot provide a distributed transaction. Work on one device at a time, or use separate copies and explicit merge.

BOM projects and build receipts also travel with the inventory and merge as records. Receipts are history, not commands: merging one does not deduct stock again. When independent builds on two devices consume the same component, resolve its stock conflict and reconcile the actual remaining quantity using both receipts. Update every device to ICit2 0.2 or newer before sharing projects/builds.

## Import history and physical counts

ICit2 0.5 includes order-import receipts and count confidence in the vault. Update all devices to 0.5 before sharing a vault containing import receipts. Pull/merge the latest inventory before importing an order: the app can prevent repeats recorded in that inventory, but disconnected copies cannot know what another device has just imported. If the same new order was imported independently on two disconnected copies, review component conflicts and use Duplicate cleanup after merging; do not sum quantities that describe the same purchase.

Older inventories have no order-import receipts. Register known old files with **Import → Preview import → Remember as already imported** to add history without changing stock. File names alone are not used as proof of a repeated or distinct order.
