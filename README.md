# Shopkit Version 1

Offline Android app for a small Indian shop: QR billing, cash / UPI / credit
payments, stock reduction, owner-PIN reports and CSV backup. Everything
stays on the shop phone — no server, no login, no paid APIs, no Drive sync.

## How the shopkeeper uses it

1. **First run (owner):** set a 4–6 digit owner PIN.
2. **Owner adds products:** Products → + Add Product → name, price, cost
   price, stock, optional minimum stock. A unique 4-digit QR code is
   created automatically (nothing to type). Save, then tap **Download
   Label PDF** on the saved screen (or Labels later) → print / share from
   the phone menu → stick the label on the product.
3. **Cashier bills:** Scan QR — the **front camera** opens by default (tap
   "Switch to rear camera" in the scanner box if needed). After scanning,
   the product **name and price appear large on screen**; tap "Add to Bill"
   only after checking them (or "Scan Again"). Manual code entry and name
   search add items directly as a fallback. Then change quantity or remove →
   Undo last item if needed → choose Cash (enter amount received, change is shown), UPI
   (tick after confirming) or Credit (customer name required) → Save Bill.
   Stock reduces automatically and the bill number increases.
4. **Receipt:** after saving, share the receipt on WhatsApp.
5. **Owner end of day:** Reports (PIN) → today/week/month totals, profit,
   best sellers, peak hours, low stock, credit balances (WhatsApp reminder
   is ready to send) → Export Sales / Products CSV (PIN) for backup.
   Saved sales can be edited or deleted only with the owner PIN.

Cashiers can scan, edit the open bill, take payment, share receipts and
view the credit list. Reports, adding products, changing prices/cost,
editing/deleting saved sales, CSV export and PIN change need the owner PIN.
Wrong PIN 5 times locks the owner section for 5 minutes.

## Tech

- Web app (HTML/CSS/JavaScript) in `www/`, wrapped as Android APK with Capacitor.
- Storage: localStorage on the phone (`shopkit_v1`).
- QR scan: html5-qrcode · QR labels: qrcode-generator + jsPDF ·
  charts: simple CSS bars. All libraries are bundled into `www/vendor/`
  at build time so the app works fully offline.
- Logic tests (Node, no install needed): `npm test`

## Build the APK (GitHub Actions — recommended)

1. Push this repo to GitHub (branch `main`) — the workflow in
   `.github/workflows/build.yml` runs on every push.
2. Open the **Actions** tab → latest **Build APK** run → download the
   `shopkit.apk` artifact.
3. Copy `shopkit.apk` to the shop phone (Android 15 tested target) and install it.

## Build locally (optional)

Requires Node 20, Java 17 and the Android SDK.

```bash
npm install
npm run build          # copies vendor libraries into www/vendor
npm test               # logic tests
if [ ! -d android ]; then npx cap add android; fi
node scripts/patch-android.js   # CAMERA permission for QR scan
npx cap sync android
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

## What's new in v1.1 (30 Dec 2026)

- **Auto QR codes:** saving a new product creates a random unique 4-digit
  code automatically — the owner never types or generates it (fixes the
  false "QR code must be exactly 4 digits" error from v1.0 testing).
  After saving, Shopkit shows the code + name and offers **Download Label
  PDF** right away.
- **Label download fixed on the phone:** labels (and CSV exports) are now
  saved through the phone's native Save/Share sheet, so they reliably
  download / print / share from Android. Single-product files are named
  e.g. `shopkit-label-1234-rice.pdf`.
- **Billing search by name:** on the Bill screen, type a product name,
  tap a result — its name and price show big on screen (same as after a
  scan) — then tap **Add to Bill**. Front-camera QR scan stays primary.

Updating from v1.0: install the v1.1 APK over the old app (same app).
If Android refuses because of how the test build was signed, uninstall
Shopkit first, then install v1.1 — note this clears data saved only in
the v1.0 test, so add products again in v1.1 (codes are now automatic).

## Notes & honest limits (Version 1)

- The owner PIN is a local lock on the phone, saved as a fast hash — not
  strong encryption. Anyone with full access to the phone storage could
  brute-force a 4–6 digit PIN. Keep the phone safe and take CSV backups.
- Camera QR scanning uses the WebView camera, front camera by default with
  a rear-camera switch. If the camera is blocked, cashiers can type the
  4-digit code or search by name — billing still works. After a scan, the
  product name and price are shown large (36px name / 58px price) and the
  item joins the bill only on "Add to Bill".
- Real phone scan/install testing on the shop phone is still the owner's
  final check after installing the APK.
- Credit balances are totals of credit bills saved in the app; there is no
  separate "mark paid" ledger in Version 1.
