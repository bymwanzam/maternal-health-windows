# Maternal Health Risk Alert: Windows app

Antenatal risk screening for health workers, working offline and synchronising when connected.

The app is the pages in `src/` shown in a Windows program (Electron, `desktop/`), with an offline
engine (`src/mobile/`). It works with the live website's server, **https://anc.rhduer.online**, and needs no change there.

This is a separate project from the website (`maternal-health-risk-alert-main`, with the PHP server) and the Android app
(`maternal-health-android`). Each has its own copy of `src/`. **A page or rule changed in one does not change in the others**: copy
risk rules, record formats and fixes of the offline engine across, so that all assess and synchronise alike.

## Install on a computer

Windows 10 or 11, 64-bit. Copy `release/maternal-health-setup-<version>.exe` to the computer (a USB stick is fine) and open it.
No administrator password is needed: it installs for the Windows user who runs it.

- The program is not signed with a paid certificate, so Windows may say *"Windows protected your PC"*: choose **More info › Run anyway**.
- A newer version installs over the old one and keeps the records. The app does not update itself.

**The first sign-in on a computer needs the internet**, to check the account and fetch its records. After that the app also opens,
signs in and saves without internet.

## Offline and synchronising

| Without internet | Needs internet |
|---|---|
| Seeing all records of your area, dashboard, risk alerts, reports, map areas and facility points | Background map pictures (streets, satellite) not seen before |
| Registering women, visits, diagnoses, corrections; Excel import and export; PDF and picture exports | First sign-in on a computer; sign-in after 30 days without contact with the server |
| Deletions, deletion requests and decisions; feedback on SMS alerts | Creating, disabling and resetting accounts; changing your own password or profile |
| Labour and maternal death tools, with reviews (when those tools are switched on in `src/lib/modules.js`) | Changing the shared risk rules and SMS setup |
| Automatic high-risk SMS alerts are queued and sent when the computer is online | SMS sent by hand: the app says clearly when it was **not** sent |

- Every change is saved on the computer first, then sent: at once when online, otherwise when the internet returns (it tries every minute).
- **The app must be open** to send. Minimised is enough. Closing it with unsent changes gives a warning; they are kept and sent next time.
- The bar at the top shows the state. Click it for the **Sync** page: what is waiting, what the server refused, and *Sync now*.
- Before sending, the app fetches the server's records and merges. Two people who changed different fields or added
  different visits both keep their work. If both changed the same field, the value of the computer that syncs last is kept and the Sync page shows both.
- A record deleted on the server while it had unsent changes is not put back silently: the Sync page offers to send it again or discard it.
- A sign-in lasts 12 hours, as on the website. After an offline sign-in and a restart, the app asks for the password once to reconnect.

## Patient data on the computer

- Records are in the Windows user's own folder, `%APPDATA%\Maternal Health`. **They are not encrypted by the app**: give each person
  their own Windows account with a password, and turn on BitLocker or device encryption.
- The server session is encrypted by Windows. Passwords are kept only as a salted PBKDF2 hash; five wrong offline attempts lock sign-in for 15 minutes.
- Uninstalling **does not delete the records** (there may be unsent changes). Before giving a computer away: Sync page ›
  *Remove my records from this computer*, then uninstall.
- **Lost or stolen computer:** reset that user's password on the website at once.
- Exported files (Excel, PDF, pictures, backup) go to the Downloads folder.

## Build

Needs Node.js, on Windows. The first build downloads about 160 MB.

```bash
npm install
npm run windows                # release/maternal-health-setup-<version>.exe
```

For a new version, raise `version` in `desktop/package.json` first. Never change `name` or `productName` there, `appId` or the address `app://mhra`:
installed apps would no longer find their records.

The tests that need a server look for the website project's `../maternal-health-risk-alert-main/php` (`MHRA_SERVER_DIR` for another place), and PHP 8.

```bash
npm test                       # rules and offline engine; without the server folder, the engine tests are skipped
```

To test the real program with a throw-away database:

```bash
npm run windows -- --dir --server=http://127.0.0.1:18787
npm run test:windows
```

## Code

| File | What it does |
|---|---|
| `desktop/main.cjs` | the window; server calls with the private session cookie, Downloads, printing, questions |
| `desktop/preload.cjs` | the few things the pages may ask of `main.cjs` |
| `desktop/prompt.*` | the small question window |
| `src/mobile/` | the offline engine (the Android project has its own copy); `boot.js` connects it to Windows |
| `scripts/build-windows.mjs` | builds the installer |
| `desktop/test/desktop.e2e.mjs` | drives the built program: offline, forced end, restart, synchronising |
