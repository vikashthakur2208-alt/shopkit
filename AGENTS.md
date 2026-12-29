# Shopkit: AI Agent Instructions

## Goal
Build Shopkit, an offline Android app (installable APK) for a small Indian shop.

## Tech
- Web app with HTML, CSS, and JavaScript (no server, no login)
- Capacitor to wrap the web app as an Android APK
- Storage: localStorage or IndexedDB on the phone
- QR scanning: html5-qrcode (open source)
- QR label PDF: qrcode-generator (open source) + jsPDF (open source)
- Charts: simple CSS bars
- Build: GitHub Actions produces shopkit.apk

## Rules
1. Everything works offline. No paid APIs. No Google Drive sync.
2. Read SPEC.md and WORKFLOW.md before writing code.
3. Build in this order: storage, products, billing, payments, stock, reports, labels, share CSV, PIN lock.
4. Owner PIN (4 to 6 digits) protects: Reports, add product, change prices, edit or delete sales, share CSV, change PIN.
5. Cashiers can scan, edit the open bill, take payment, share receipt, and view credit list.
6. Never store secrets, keys, or passwords in the code.
7. Keep the UI simple and large-button for phone use.
8. Write a short README.md explaining how to build the APK.

## Done when
- shopkit.apk builds from GitHub Actions.
- A test product can be created, scanned, sold, and appears in Reports.
- PIN blocks owner-only screens for cashiers.
