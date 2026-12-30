# Shopkit Version 1.3.1

Offline Android app for a small Indian shop: QR billing, cash / UPI / credit
payments (with optional discount), stock reduction, owner-PIN reports and CSV backup. Everything
stays on the shop phone — no server, no login, no paid APIs, no Drive sync.

## How the shopkeeper uses it

1. **First run (owner):** set a 4–6 digit owner PIN.
2. **Owner adds products:** Products → + Add Product → name, price, cost
   price, stock, optional minimum stock. A unique 4-digit QR code is
   created automatically (nothing to type). Save, then tap **Download
   Label PDF** on the saved screen (or Labels later) → the phone's share menu
   opens with the PDF → Save to phone, Print or WhatsApp → stick the label on
   the product. (v1.3 writes the file to the app's own cache folder first —
   the method the earlier version used is rejected by Android 13+.)
3. **Cashier bills:** The **front camera starts automatically** on the Bill
   screen and scans by itself — hold the QR label in front of it (tap
   "Switch to rear camera" in the scanner box if needed). After it detects a
   code, the product is **added straight to the bill automatically** — no
   pop-up screen, no tap needed — with a small "Added: name price" confirmation,
   and the camera stays ready for the next item. The same label held in front
   of the camera adds only once (about 2 seconds). Manual code entry and name
   search also add items straight to the bill. Then change quantity or
   remove → Undo last item if needed → optionally type a **Discount (₹)**
   (leave blank for none; Payable = Total − Discount updates live on screen) →
   choose Cash, UPI or Credit (customer name required for credit) → Save Bill.
   No cash-received amount and no UPI confirmation tick are needed. Stock
   reduces automatically and the bill number increases.
4. **Receipt:** after saving, share the receipt on WhatsApp.
5. **Owner end of day:** Reports (PIN) → gross total (before discount),
   total discount given, net total received, profit after discount (net
   payable − item costs), Cash/UPI/Credit totals on the net payable amount,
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

Requires Node 20, Java 21 (Capacitor 8) and the Android SDK.

```bash
npm install
npm run build          # copies vendor libraries into www/vendor
npm test               # logic tests
if [ ! -d android ]; then npx cap add android; fi
node scripts/patch-android.js   # CAMERA only, no INTERNET, no backup, API 36, version 1.3.1
npx cap sync android
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

## Google Play build (v1.3.1, in preparation)

- The Play build targets **API 36** (required for new apps), applicationId
  `com.shopkit.app`, versionCode 5 / versionName 1.3.1, **CAMERA permission
  only** (no INTERNET), and `allowBackup="false"` — Shopkit stays fully
  offline with data only on the phone.
- CI builds a signed release bundle (`.aab`, required by Play) **only when**
  the signing secrets below are set. The debug APK build still runs either
  way, and the GitHub Release APKs (v1.0–v1.3) for direct installs are
  unchanged: https://github.com/vikashthakur2208-alt/shopkit/releases
- Signing setup (GitHub → Settings → Secrets → Actions):
  `SHOPKIT_KEYSTORE_BASE64` (upload keystore, base64), `SHOPKIT_KEY_ALIAS`,
  `SHOPKIT_STORE_PASSWORD`, `SHOPKIT_KEY_PASSWORD`. The workflow decodes
  them into `android/` at build time. **Never commit the keystore,
  passwords or `keystore.properties`** (they are git-ignored) and never
  print them. Keep a private backup of the upload keystore and its
  passwords — every future Play update is signed with it; losing it means
  asking Play support to reset the upload key.
- Play listing package (icon, feature graphic, screenshots, descriptions,
  data-safety and content-rating answers): `assets/play/listing.md`.
- Privacy policy page source: `docs/privacy.html` (hosted via GitHub Pages).

## What's new in v1.2 (30 Dec 2026)

- **Simpler payment:** selecting Cash or UPI is enough to Save Bill — the
  "Cash received / Change to give" fields and the "UPI payment received and
  confirmed" tick from v1.1 are removed.
- **Optional Discount (₹):** blank by default, never compulsory. Typing a
  discount updates Payable live (Total − Discount = Payable); a discount
  larger than the bill total is rejected with a clear message. Saved sales
  store gross total, discount and payable.
- **Reports show the discount impact distinctly:** Gross total (before
  discount), Total discount given, Net total received, and Profit after
  discount (net payable − item costs). Cash/UPI/Credit totals and credit
  customer balances use the net payable after discount. Receipts, the
  saved-sale view and the CSV export (now with `gross_total`, `discount`
  and `payable_total` columns) show the same figures.
- **QR auto-scan:** the front camera starts automatically on the Bill
  screen and detects labels by itself; after "Add to Bill" (or Cancel /
  Scan Again) it is ready again immediately for the next item.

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

Updating from v1.1: install the v1.2 APK over the old app (same app).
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
