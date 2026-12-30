# Shopkit — Google Play listing package (v1.3.1)

Application ID: com.shopkit.app
Category (proposed): Business
Contact email for listing: [TO CONFIRM — see blockers]

## Short description (80 chars max)
Offline QR billing, stock and reports for small kirana shops.
(61 characters)

## Full description
Shopkit bills a small shop from the phone in your pocket — fully offline, no sign-up, no internet needed.

HOW IT WORKS
• Scan a product's QR label with the front camera and it adds straight to the bill automatically — no pop-up, ready for the next item.
• Don’t have a label handy? Search the product by name, or type its 4-digit code, and it goes on the bill the same way.
• New products get a unique 4-digit code automatically. Download or share QR labels (PDF) for each product and stick them on the shelf.
• Adjust quantity or remove an item before saving. Undo removes the last item added.

SIMPLE PAYMENTS
• Cash, UPI or Credit — pick one and save. No extra tick-boxes, no cash-received entry.
• Discount is optional: leave it blank, or enter an amount and it subtracts from the bill total (₹100 total − ₹10 discount = ₹90 payable).
• Credit bills ask for the customer name and build a balance list you can remind on WhatsApp.

REPORTS THAT SHOW THE FULL PICTURE (owner PIN)
• Gross total, total discount given, net amount received, and profit after discount — for today, or a day/week/month range.
• Sales by payment type, best sellers, peak hours, and low-stock list (each product has its own minimum).
• Saving a bill reduces stock automatically.

SAFE BY DESIGN
• Everything stays on the phone: products, bills and reports are stored locally. No account, no ads, no tracking.
• An owner PIN protects Reports, adding products, price changes, editing or deleting saved sales, CSV backup and PIN change. Wrong PIN 5 times locks the owner section for 5 minutes.
• Share the receipt on WhatsApp if you wish, export a CSV backup, or print labels — only when you tap to.

Made for kirana and general stores in India with 50–300 products.

## Content rating questionnaire (proposed answers — confirm in Play Console)
Everyone / no issues. The app contains none of: violence or gore, sexual content or nudity, profanity, controlled substances, gambling, horror/fear themes, or user-generated public content. No chat, no social features, no location. Camera is used on-device only for QR labels on the shop's own products.

## Data safety (from code/permissions audit — verify final AAB before submitting)
- Data collected: No
- Data shared: No
- Data encrypted in transit: N/A (nothing transmitted)
- User can request deletion: Yes — uninstalling the app or clearing app storage deletes all locally stored data
- Data types: product names/prices/stock, bill items and amounts, payment type, discount, credit customer name — all stored only in on-device local storage (shopkit_v1); no network transfer, no analytics, no ads SDKs found in code audit.
- Camera permission: processed on-device to detect QR codes; images not recorded or uploaded.
- Note: WhatsApp receipt/reminder buttons open the external WhatsApp app/browser at the user's tap; the app itself sends nothing.

## Declarations (proposed)
- Ads: No ads.
- Target audience: Adults / business users (shop owners and cashiers). Not directed at children.
- News app: No. Government app: No. Financial-features declaration: No — the app records Cash/UPI/Credit tender types offline; it does not move money, hold balances, or provide financial services.
- In-app purchases/subscriptions: ask_parent
