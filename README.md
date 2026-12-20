# RallyCOD — Private Multiplayer Coordinator (0.2.2)

**Rally** is a provisional interface name for the project. This is an original launcher and private session coordinator, not a game or an engine merger. This public repository contains only the application source, general setup instructions, and automated tests.

## Start here

Requirements: Node.js **24 or later** (including npm) and Git for Windows for automatic updates. Windows is required for real executable launching and process detection. Install dependencies from a trusted npm registry. If you have an older ZIP install, see the migration instructions below.

```powershell
git clone https://github.com/KOSTheory/RallyCOD.git cod-games-launcher
cd cod-games-launcher
npm install --no-package-lock
npm run desktop
```

### Troubleshooting Electron installation (v0.1.3)

If npm reported that Electron's postinstall script was blocked, update your existing Git clone first:

```powershell
git pull --ff-only
npm install --no-package-lock
npm run desktop
```

Rally now pins Electron **45.8.2**, which downloads its native executable on the first launch rather than requiring a dependency postinstall script. Leave npm's install-script restrictions enabled. The first launch needs Internet access to Electron's official download host and may take longer than usual.

The pre-launch script checks that the pinned Electron package is installed and repairs an older or incomplete package before attempting to start it. If the executable download itself fails, retry the command after checking connectivity. To request the official Electron package's download step explicitly, run `node .\node_modules\electron\install.js` inside the updated project directory.

The earlier audit warning cannot be identified from an install summary alone. If you want to review advisories, generate a local lockfile first:

```powershell
npm install --package-lock-only --ignore-scripts
npm audit
```

Do not run `npm audit fix --force` blindly; it can modify the tracked package manifest and introduce incompatible dependencies. The local generated lockfile stays ignored by Git.

### Updating Rally from GitHub

Version **0.1.2** introduces the desktop **Updates** panel. Your update source is the Git checkout's HTTPS `origin` and currently selected branch (official source: [KOSTheory/RallyCOD](https://github.com/KOSTheory/RallyCOD), `main`).

1. Open **Updates** in the desktop header and review the source.
2. Select **Trust repository** to approve builds from that exact remote and branch. Only trust repositories whose code you are willing to run.
3. Select **Check for updates** to compare the installed version against the latest stable version on the branch.
4. Choose **Install on next launch** or enable **Automatically install newer builds on launch**. Close and reopen Rally using `Start Rally.cmd` or `npm run desktop`. The startup script checks the trusted source and applies verified fast-forward updates before loading Electron.

The updater never edits a running build, force-resets Git history, discards local edits, overwrites ignored data files, or updates through an untrusted origin. If the check fails (e.g. offline), the installed build can still run. The app refuses an update if Git history has diverged or the checkout has local changes; commit or move your own changes rather than deleting them. It refreshes npm dependencies when the dependency manifest or lockfile changes. If that refresh fails, the launcher does not start with mismatched dependencies and retries on the next launch.

**Automatic updates are opt-in.** No signed-release verification or packaged Windows installer is implemented yet, so do not enable updates for a repository you do not trust. Git HTTPS and local credentials protect transport; they do not guarantee that every repository commit is safe.

For command-line checks, use `npm run update:check` after trusting the source in the app.

#### Migrate an older ZIP installation without losing the local profile

Close Rally and any manually running coordinator. Keep your previous folder as a full backup. If it is named `cod-games-launcher`, open PowerShell in its parent folder and run:

```powershell
Rename-Item cod-games-launcher cod-games-launcher-backup
git clone https://github.com/KOSTheory/RallyCOD.git cod-games-launcher
Copy-Item .\cod-games-launcher-backup\launcher.sqlite* .\cod-games-launcher\ -ErrorAction SilentlyContinue
cd cod-games-launcher
npm install --no-package-lock
npm run desktop
```

Use the same exact folder path as before if you want to preserve the existing Electron file-based profile identity. Local installations and monitor preferences are in Electron's user-data folder, and the database is not tracked in Git; do not reset the saved identity unless you intend to forget it. If no database existed yet, the copy command can be skipped. Do not delete your backup until you have confirmed the account and history work.

#### Publishing newer builds

Update the stable semantic version in `package.json` (for example `0.1.10`), update the displayed fallback version in the HTML and release notes, run `npm test`, then commit and push to `main`. The updater discovers versions on the branch; it will not install commits that have no version increase. Do not force-push the release branch. Keep local databases, credentials, installer files, and developer notes out of Git. The update preferences and download/launch state are locally ignored under `.rally-updates/`. When a reproducible npm lockfile is ready, it should be reviewed and committed intentionally (the current source ignores generated local lockfiles).

### Coordinator startup

**Since 0.1.1:** the desktop automatically starts its local matchmaking coordinator on `127.0.0.1:4317` when the default connection is selected. It waits for the health check before connecting, reuses a compatible running coordinator, and stops only its own child process when you close the app. Enter your display name and select **Connect**. No separate terminal is required.

For Windows, after installing dependencies once, you can double-click `Start Rally.cmd` to check for approved updates and launch the desktop.

For browser-only testing, explicitly run `npm start` and keep that terminal open; visit **http://127.0.0.1:4317/**. Do not open the HTML file directly.

### Troubleshooting connection setup

1. Confirm Node.js 24 or later with `node -v`.
2. In Connection settings, select **Use local coordinator** (default: `ws://127.0.0.1:4317/ws`).
3. If the app reports port 4317 is in use by an older coordinator, stop the old terminal with Ctrl+C and retry. The app will not terminate unrelated processes.
4. To diagnose startup manually, run `npm start` and read its terminal output. A healthy server returns JSON at `http://127.0.0.1:4317/health`.
5. To join a friend's private coordinator, use that trusted server's address in Connection settings; independent local coordinators on different PCs do not share lobbies.


The desktop uses Electron with an isolated preload and a local, bundled frontend; renderer code cannot run arbitrary OS commands. The coordinator is a Node.js WebSocket service with SQLite persistence. Electron is an implementation choice for this first increment rather than Tauri, which can be reconsidered after the handshake works reliably.

### Solo test (v0.1.5)

You do not need another player to exercise the complete Rally lobby workflow. Configure at least one game under **Game installations** (or simulate an installation in the browser preview).

1. Select **Start solo test** on Session lobby. If you already created a private lobby and are on **Waiting for your party**, use the same button there while you are its only player.
2. Choose your game, mode and map. Each choice advances immediately. Select **Host solo test**.
3. Select **Launch selected match** (CoD 4), **Launch WaW & copy mode** (WaW), or **Launch [game]** (other titles) to test the real local executable, or **Simulate game ready** to test just Rally without opening a game. If you launched normally through Steam, Rally also checks for its running process.
4. For a real launch, verify the chosen mode/map in-game and check the confirmation box. Select **Mark test session ready**, then **I'm Loaded / Continue Test** in the launcher or desktop overlay. No endpoint is needed for solo practice. Manual-setup titles require you to create the selected custom game in their own menus if you want to test real gameplay.
5. Enter a practice score, submit it, confirm results, then select **Finish test**.

A solo test is labeled throughout the flow, cannot be joined by another player and does not award XP or write a match to history. The normal private multiplayer lobby still requires at least two players. Simulated readiness tests Rally's interface, not actual game launch, connection or multiplayer compatibility. A real launch can validate local process detection and overlay behavior, but does not validate remote multiplayer or automatically play a match.

### Match setup integration (v0.1.9)

The host's launch action now uses the lobby's locked game, mode, and map. Guests still launch normally and join the host. Only the game codes from the bundled registry can enter a command or argument list; arbitrary commands and user-supplied arguments are not accepted.

| Title | Host setup |
| --- | --- |
| WaW | **Launch WaW & copy mode** launches without startup arguments and copies only the mode. After submitting it separately at the fully loaded multiplayer menu, select **Mode entered: copy map** and submit the map separately. |
| CoD 4 | Experimental **Launch selected match**, with CoD 4's distinct TDM code `war`. Use **Open game only** if startup map loading fails. |
| BO2 | Guided setup in Multiplayer → Custom Games → Setup Game. Retail PC does not expose the classic console; no verified direct map/mode startup interface. |
| MW2, AW, BO3 | Guided private/custom-game setup until title-specific integration is verified. |

For CoD 4’s experimental automatic launch, Rally passes `+set dedicated 0`, the network-bind request and the corresponding `+set g_gametype ... +map ...` arguments. Solo launch requests a loopback bind (127.0.0.1); actual game versions may interpret or ignore parameters, so this is not a guarantee of network isolation. Party hosting requests the game's normal bind and explicitly prompts you to use a trusted private network. No firewall changes or port forwarding are performed. If the game is already open, or ignores the startup options, use **Open game only** or the normal private game menu; optional **Copy mode** and **Copy map** provide separate console commands to enter in your own local game, mode first. Do not paste them on public servers. Do not restart or terminate an existing game automatically.

**WaW separate-command handoff (v0.1.9):** Retail WaW testing showed that the private game menu and separately entered console commands worked after multiplayer initialization. Startup map loading crashed in v0.1.6; a combined console line also crashed in v0.1.8. The precise cause inside the engine remains unverified. Rally no longer generates a combined line, and the command-copy helper rejects semicolons and line breaks.

1. Select **Launch WaW & copy mode**. Rally opens the normal executable with zero extra arguments and copies only the mode command, e.g. `/g_gametype tdm`. Wait for the multiplayer menu to finish loading. If the campaign process is detected, select Multiplayer.
2. Open the in-game console (~), paste the mode alone and press Enter. Wait for it to finish.
3. In the launcher or overlay select **Mode entered: copy map**, then paste and enter the map command, e.g. `/map mp_castle`, separately. **Copy mode again** and **Copy map again** are available as needed. If the multiplayer process closes, the sequence resets. Never batch or paste the two commands together.
4. Verify the loaded map/mode, then confirm your ready state in Rally. This flow is for trusted private/local matches only. The ordinary Start New Server menu remains a fallback.

A process listing does not prove menu readiness or command execution. The copy step is explicitly initiated by the user; Rally never sends console input, uses a timing guess, edits game files, or accesses game memory. Fully unattended map loading remains unimplemented in retail WaW. Plutonium is not required for this test.

Both the launcher and overlay show the expected mode/map. For a real host, explicitly check that the in-game selection matches before marking the session ready. This is human verification, not game state detection. The browser and simulated solo mode don't require this check. No game files, config patches, mods, memory hooks, or input injection are used.

Technical references: [WaW community server configuration and mode rotation](https://community.pbbans.com/topic/70157-full-server-configs/), [WaW map code list](https://krewgaming.com/threads/8620/), [CoD4 server guide](https://github.com/Gerst20051/Game-Mods/blob/master/Call%20of%20Duty%204/Docs/Dedicated%20Server%20Guide.txt), [BO2 PC developer discussion](https://steamcommunity.com/app/202970/discussions/0/648816742845492683/). The generated arguments and expected codes are tested; game behavior is not yet validated on Windows.

### Two simulated players on one computer

1. Open the coordinator page in two separate browser profiles (e.g., normal window plus private/incognito window). Use distinct display names.
2. In both, open Game installations and simulate the CoD 4 installation. These are **browser-only simulations**, not ownership claims or detected files.
3. Create a lobby in one window and share its randomly generated code with the other.
4. Start voting. Both players vote for a game, then mode, then map. Ties use the registry's order.
5. Have one player volunteer for hosting and the other pass. When there are multiple volunteers, lowest reported ping wins, then highest reported upload. If all pass, someone must volunteer.
6. Both players simulate a running game. The host enters a sample local endpoint (e.g., `192.168.1.10:28960`) and selects "Session is up." The address is for this test only; do not connect to unknown hosts.
7. Each player confirms loaded / joins. The non-host gets a validated connection command on their clipboard. The session moves to playing after both confirm. No game traffic is sent by the coordinator.
8. The host submits the score and winner(s). Both players independently confirm. A strict majority is required. The winner receives 150 XP, the other player 100 XP. Check each Global profile.
9. Leave the completed lobby. SQLite saves profiles and history; the active lobby does not survive a coordinator restart.

### First Windows test

Version 0.1.4 adds World at War, Advanced Warfare and Black Ops III alongside Black Ops II, CoD 4 and MW2. In **Game installations**, select the appropriate executable and then use **Test launch** or open the game through its original launcher and use **Check running**. This local process check does not require another player; it does not join a match, show the lobby overlay or award XP. For BO3, select Multiplayer in the game after launch. If launching directly fails (for example a storefront client must launch the game), open it normally and check the process. Real game connectivity remains to be tested.

Use the same Rally build on both sides of a private multiplayer test. Older coordinators do not recognize newly added game IDs.


- Configure the verified local multiplayer executable in Game installations for each player. Ensure you own the games and use compatible versions; name checking is not digital ownership or file integrity verification.
- Start a private lobby; launch the selected executable using the launcher and verify that the process is detected by Windows `tasklist`. Actual game files are never included in this project.
- Configure the preferred overlay monitor under Connection settings. The native window is separate, always on top, and does not hook/inject into the game. Use windowed or borderless game mode if exclusive fullscreen obscures it.
- For CoD 4 and WaW, the host must create the private game manually and enter its IPv4/port; the non-host pastes the copied `/connect` command into the console. For MW2, BO2, AW and BO3, manually send/accept the normal in-game/Steam invite. The launcher never executes host-supplied strings.
- In the overlay or launcher, confirm loaded only once the main menu is ready. Gameplay and in-game verification remain manual. This first build does not know whether a player actually entered or completed a game.

### Trusted LAN testing

The automatically managed local server always listens **only on 127.0.0.1**. The separate manual coordinator supports trusted LAN testing. For a closed private test on your own LAN, explicitly bind the coordinator to a LAN-reachable interface, e.g.:

```powershell
$env:LAUNCHER_HOST="0.0.0.0"
npm start
```

This uses unencrypted WebSockets. Do not expose it to the internet or enable router port forwarding. To use two Windows desktops on a trusted network, in the second client's Connection settings enter `ws://<trusted-coordinator-LAN-IP>:4317/ws`. Both clients must connect to the same coordinator. Only open the port on a trusted private network if necessary. The browser preview works at the coordinator's own HTTP address rather than as a remotely privileged client. A production coordinator requires authentication hardening, TLS/WSS, stricter origin policy, deployment controls and security review first.

## Supported game adapter registry

| Game | Executable name | Join method | Stat source |
| --- | --- | --- | --- |
| Call of Duty 4: Modern Warfare (2007) | iw3mp.exe | Validated IPv4/port → clipboard | Tier 3 |
| Modern Warfare 2 (2009, original) | iw4mp.exe | Manual in-game invite | Tier 3 |
| Black Ops II (2012) | t6mp.exe | Manual in-game invite | Tier 3 |
| World at War (2008) | CoDWaWmp.exe | Validated IPv4/port → clipboard | Tier 3 |
| Advanced Warfare (2014) | s1_mp64_ship.exe | Manual in-game invite | Tier 3 |
| Black Ops III (2015) | blackops3.exe | Manual in-game invite | Tier 3 |

The added adapters expose an initial base-game multiplayer selection for Team Deathmatch, Search & Destroy and Free-for-All. DLC, Zombies, automatic game-mode selection and additional titles are not implemented here. The executable names are based on the Steam configurations for [WaW](https://steamdb.info/app/10090/config/), [AW multiplayer](https://steamdb.info/app/209660/config/) and [BO3](https://steamdb.info/app/311210/config/).

The historical names and initial map/mode list follow the specification and are illustrative, not validated against every retail, Steam, or community-client version. No proprietary assets are bundled. Registry: `public/games.json`.

## State flow and integrity

```text
Private proto-lobby (shared installed manifest)
 → Vote: game → mode → map
 → Opt-in host election
 → Launch / host session up
 → Process detection + manual loaded/join
 → Playing
 → Pending manual results
 → Strict majority confirmed
 → XP + persistent history
```

The coordinator is authoritative for phase transitions, vote choices, owner/host permissions, locked roster, and a result confirmation quorum. Only the leader may start/cancel. Only the elected host supplies connection details and results. Correcting results clears prior confirmation votes. Results and XP are committed atomically in SQLite with unique match IDs to prevent duplicate awards. Completing a session gives 100 base XP and winners get 50 additional XP. Level increments every 500 XP. These numbers are provisional defaults, not requirements in the brief.

Clients have opaque local profile tokens; server stores token hashes. The database contains profiles and match histories. Active lobbies live in memory. The MVP defaults to private lobby codes and does not include a public matchmaking service, user account recovery, global online directory, cryptographic attestation of game files or results, disconnect timeout/reassignment, or public deployment protections. A disconnected player can reconnect using their existing token, but the session may stall until all players vote or the leader cancels it. Browser simulations are deliberately available for local testing, so manifests, readiness, voluntary network quality metrics and results are self-reported. Do not treat them as anti-cheat evidence.

## Files

- `src/coordinator.mjs`: phase machine and validation
- `src/server.mjs`: WebSocket relay and local browser UI server
- `src/store.mjs`: SQLite profiles, results, XP
- `src/registry.mjs`: title registry and connection validation
- `public/`: shared frontend, JSON registry
- `desktop/`: Electron shell, Windows process detection, overlay, restricted IPC
- `tests/`: unit, persistence, WebSocket integration, optional browser smoke tests
- `scripts/`: pre-launch Git updater and command-line update check

## Tests

```powershell
npm test
```

The automated tests cover the shared game filter, full voting and handshake, host and phase access checks, strict connection sanitation, explicit majority and result correction, duplicate-XP prevention, SQLite restart, profile reconnection, full two-player WebSocket progression, automatic local coordinator startup and file-origin login, identity persistence across managed restarts, reuse of an already running coordinator, port conflict handling, missing Node diagnostics, Git update detection, scheduling, automatic update, database preservation, changed-origin protection, divergent history, dependency-install recovery, Electron package preflight, multiplayer voting and confirmed results for WaW, AW, BO3 and BO2, plus the entire solo practice flow (including one WebSocket client), solo conversion permissions and isolation from persistent XP/history, plus local map/mode launch argument mapping, manual fallbacks and rejection of untrusted commands, and renderer host-only dispatch and readiness confirmation, including the WaW menu-first launch regression, separate-command handoff, rejection of combined or multiline commands, overlay progression, and campaign/multiplayer process classification. The tests passed in the supplied Linux development environment. Native Windows execution and real game connectivity were **not** tested.

The optional browser smoke test requires Playwright's own Chromium installation:

```powershell
npx playwright install chromium
npm run test:browser
```

The script covers both the two-player and simulated solo workflows, but was not successfully run in the supplied environment: its Chromium launcher existed without the actual browser binary. Electron was also unavailable in that environment. No installer or compiled Windows executable is included yet.

## Next development milestones

- **Phase 1 validation:** test actual Windows launches/monitor behavior with legally installed games, verify title-specific compatibility and invite instructions, then add UI regression coverage; harden auth/access and connection loss.
- **Phase 1 extension:** public queue only after security review; party management and queue matching, explicit cancellation/rejoin policies; packaging and reproducible dependency lockfile.
- **Phase 2:** local plain-text log watching for classic titles; add additional titles from the original 2003–2015 scope; game version/path/hash warnings.
- **Phase 3:** scoreboard screenshot OCR with correction/confirmation; cross-game challenges, leaderboard, prestige and head-to-head history.


## Launch providers in 0.2.0

Update the coordinator and all party members together. Under Game installations choose the original multiplayer executable, then link your own trusted launcher for each game. Plutonium (plutonium.exe) opens its normal launcher for WaW and BO2. Select T4 or T6 multiplayer there. For Advanced Warfare choose alterware-launcher.exe in the game's directory. Rally requests s1-mod. These experimental integrations require existing legitimate installations and any authentication the client requires. Rally checks filenames and locations only. It does not install clients or verify ownership, version or server compatibility.

Community preferred offers the community client first, then Original / Steam. Community only excludes the original executable from voting. Original only excludes community clients. Only the common provider names are used in matchmaking. Local paths stay on the desktop. Voting selects a shared provider. See the host fallback below. The original route launches the configured executable, which may invoke Steam.

Community readiness is manual. Confirm the multiplayer menu in Rally and set up the agreed private match yourself. The overlay relies on that confirmation. No server provisioning or automatic community joining is included. Browser simulations and older participants advertise original only. WaW's separate console steps apply to the original client.

## Automatic discovery in 0.2.1

Open **Game installations** in the desktop app. Rally checks Steam's Windows user registry entry, default Steam locations and libraries listed in libraryfolders.vdf at startup. It looks for Plutonium on the desktop, in Downloads and in common Plutonium folders. It checks game folders for supported clients, including AlterWare beside the Advanced Warfare executable.

**Rescan** repeats the default search. **Scan folder** adds a folder, its immediate subfolders and its Steam common directory for that scan only. For a portable launcher, select its containing folder. The browser preview has no scanner.

Check the full path, choose **Use** or **Replace** and confirm the file. Link the base game before its launcher. Scanning never starts programs or changes saved paths. Matching filenames do not establish authenticity. Only link executables you trust. Missing or inaccessible folders are skipped. Manual selection remains available.

## Community session preparation in 0.2.2

Update the coordinator and every desktop before playing. In **Game installations**, link Plutonium for each installed title and select **Community preferred**. Try **Start solo test** or host a party. After the vote, **Open Plutonium** checks for an existing launcher or bootstrapper before opening your linked file. Choose T4 Multiplayer for WaW or T6 Multiplayer for BO2.

Windows process detection is best effort. Both games can share the same image name. Rally displays the voted match in its overlay and clears readiness when the observed client exits. Confirm the correct multiplayer menu yourself. AlterWare uses manual readiness. Rally never submits console commands to community clients or edits their files.

Rally selects the joining method automatically. The host checks mode and map in the game and shares their Plutonium name, which Rally remembers locally for future sessions. Follow each other on Plutonium first.

- **WaW** — Start a Private Match. Once the host loads in, guests use F10 or Home and double-click the host in Friends List.
- **BO2** — Use Custom Games and Setup Game. Invite guests through Friends (F).

See [Plutonium's custom games guide](https://plutonium.pw/docs/custom-games/) for networking requirements.

Before confirming the session, the elected host can switch everyone to **Original / Steam** if all players allow it. Close the community game first. Votes stay intact and everyone launches their configured original executable manually. A community-only preference prevents this switch.
