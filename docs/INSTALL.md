# Install ICit2

Download the application from [GitHub Releases](https://github.com/MrChaos1314/ICit2/releases/latest). These builds are for **64-bit Intel/AMD PCs (x64)**. Node.js is included in the application runtime; you do not need to install development tools. ARM devices and macOS are not included in this release.

## Windows

Download `ICit2-VERSION-windows-x64-setup.exe` and open it. The installer lets you choose a folder and adds ICit2 to the Start menu and desktop. Install as your normal user. Close ICit2 before updating, then run the new installer.

The installer is not code-signed, so Windows may show an unknown-publisher or SmartScreen prompt. Verify that the download came from this project's release page before choosing to run it. Do not disable antivirus or system protections. Windows 10 or later is required by the bundled Electron runtime.

## Ubuntu, Debian, and Linux Mint

Download `ICit2-VERSION-linux-x64.deb`. Open it in your software installer, or run this in the download folder, replacing `VERSION` with the downloaded version:

```sh
sudo apt install ./ICit2-VERSION-linux-x64.deb
```

Open **ICit2** from the application menu. Install a newer `.deb` the same way to update it. Remove the application with `sudo apt remove icit2`; your exported inventory and user profile are separate.

## Other Linux distributions

Download `ICit2-VERSION-linux-x64.tar.gz`, extract the complete archive, and run the included installer as your regular user:

```sh
tar -xzf ICit2-VERSION-linux-x64.tar.gz
cd ICit2-linux-x64
bash install.sh
```

Open **ICit2** from the application menu. The installer copies the app to `~/.local/share/icit2` and creates `~/.local/share/applications/ICit2.desktop` (or uses `XDG_DATA_HOME` if set). Close the app before installing an update. This also updates an existing ICit2 installation in that location.

You can run `./ICit2` directly from the extracted folder without installing. Keep the whole folder together. A graphical Linux desktop and its usual Chromium runtime libraries are required. The sandbox stays enabled; distributions must support the Chromium sandbox. Do not run the application as root.

To remove this user installation, delete the `icit2` application folder and `ICit2.desktop` menu entry above. Your profile under `~/.config/icit2` is separate; keep it if it contains recovery data.

## Linux source checkout

Run `npm run shortcut` in the checkout to create a local `ICit2.desktop` launcher for `start.sh`. Regenerate it after moving the folder. The generated absolute paths stay outside Git. This command leaves the installed application and menu entry unchanged.

## Move your inventory to another device

In ICit2, choose **Sync & export** and export the complete `.icit` file. Copy it to the other device and open it in ICit2. Protected files require the same inventory username and password. Unencrypted files require ICit2 0.18 or newer and open without credentials. The file includes your parts, attachments, and preferences. Installing the application does not transfer your inventory automatically.

Keep all devices on version 0.14 or newer when sharing inventories containing preferences. Keep an exported backup before upgrading. Updates are manual: download and install the new release.

On desktop, select your local synced `.icit` file on the start screen and enable **Open this file automatically on this device**. The app selects it again on startup and saves edits there after opening. Configure this separately on each computer because a Nextcloud path on one device usually differs from the path on another. Missing sync files produce a notice and are not replaced from local recovery.

## Verify a download

Each release includes `SHA256SUMS.txt`. Compare the relevant entry with `sha256sum FILENAME` on Linux or `Get-FileHash FILENAME -Algorithm SHA256` in PowerShell. These checks detect incomplete or changed downloads; they are not a publisher signature.
