# Modules page

Settings has a Modules page for everyone ("Install and remove modules"). It reads "Modules add pages to Talyx. They are free and download from the latest Talyx release on GitHub." and lists each module the latest release offers: "Not installed. Version {version} is available." with Install, or the installed "Version {version}" with Uninstall (and Update when the release has another version). Install downloads the module's bundle and its signature, checks the signature and starts it: its page joins the dock (Workflows). Uninstall asks first in an "Uninstall {name}?" dialog and keeps the module's data.

## Sub-features

- `modules-list` is the Modules page row per module, read from the release's `modules.json`. Offline it shows "Talyx could not check for modules. Check your connection and reopen this."
- `modules-install` installs a module: the row turns to "Version {version}" with Uninstall, the module's page shows in the dock, and the run's user data holds `modules/<id>/bundle.json` and `bundle.sig`.
- `modules-uninstall` opens the "Uninstall {name}?" confirmation with Uninstall and Cancel; Uninstall removes `modules/<id>/` and the dock entry.

## How to get to it (user POV)

- Settings in the sidebar footer, then Modules in Settings pages.

## Driving it with control-talyx

Preconditions:

- An isolated run with the engine installed into the run's home (see [First-run setup](./first-run-setup.md)): the engine gate has no Settings.
- A dev run installs from `TALYX_MODULES_URL` instead of GitHub, the latest release has no modules before the first release that ships them. Build and sign them into a folder (`npm run build:modules -- /tmp/tv-rel`, then `node scripts/sign-feed.mjs /tmp/tv-rel/module-*.json`, which needs the owner's update key), serve it (`python3 -m http.server 8765 --bind 127.0.0.1` in that folder) and start the run with `TALYX_MODULES_URL=http://127.0.0.1:8765/`.

- **Open.** Run `control-talyx browser click --role button --name "Settings" --exact`, then `control-talyx browser click --role button --name "Modules"`. The heading reads "Settings: Modules" and the Workflows row offers Install.
- **Install.** Run `control-talyx browser click --role button --name "Install" --exact`, then `control-talyx browser wait --role button --name "Uninstall" --timeout 60000`. The row reads "Version {version}" and the dock's `Sections` has a Workflows button.
- **Side effect.** `ls <run userData>/modules/workflows` lists `bundle.json` and `bundle.sig`; `control-talyx settings` holds no license key.
- **Proof.** Run `control-talyx browser snapshot --path /tmp/talyx-verify/evidence/modules-page/after.aria.txt` and `control-talyx browser screenshot --path /tmp/talyx-verify/evidence/modules-page/after.png`.
- **Uninstall.** Run `control-talyx browser click --role button --name "Uninstall" --exact`, then `control-talyx browser wait --role dialog --name "Uninstall"`. Confirm with the dialog's own Uninstall (see Gotchas). The row is back to Install and `modules/` is empty.

## Gotchas

- The dialog's Uninstall and the row's Uninstall share a name. `browser click` takes the first match, the row's; to confirm, click inside the dialog (Playwright over CDP: `page.getByRole('dialog').getByRole('button', { name: 'Uninstall', exact: true })`).
- `launch` wipes the run directory, the installed engine with it. To switch code and keep the engine, respawn `electron-vite dev` by hand (memory: isolated engine recipe).
- A bundle signed with any key but the update key shows "The module is not signed by Talyx." as a toast and installs nothing.
- Name not from i18n: "The module is not signed by Talyx." and the download errors come from main (`src/main/infrastructure/modules/signing.ts`, `catalog.ts`).
- Run 2026-12-04, isolated, engine in the run's home, Workflows 0.6.0 from a local signed folder: `modules-list`, `modules-install` (Workflows page opened, "No workflows yet") and `modules-uninstall` proven.
