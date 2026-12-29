# Shopkit Version 1 Specification

## Products
- Fields: QR code (4 digits, unique), name, price, cost price, stock, minimum stock (optional)
- Unknown QR code: offer to add the product (owner PIN required)

## Billing
- Scan QR, item added to cart
- Change quantity or remove item before saving
- Subtotal and total shown
- Bill number auto increments
- Undo last added item

## Payments
- Cash: enter amount received, show change due
- UPI: record after cashier confirms
- Credit: customer name required

## Sales (saved on phone)
- Fields: bill number, date, time, items, subtotal, total, payment type, customer name (if credit)
- Saving a sale reduces stock for each item
- Saved sales can be edited or deleted only with owner PIN

## Stock
- Optional low-stock alerts (switch in Settings)
- Alert shows when stock is below product minimum

## Reports (owner PIN)
- Today's summary: total sales, number of bills, cash, UPI, credit totals
- Profit per item and per day (uses cost price)
- Best sellers by quantity and by amount
- Peak hours chart
- Low stock list
- Credit balances per customer
- Date range: day, week, month

## Labels
- Generate QR label PDF for each product (4-digit code, name, price)
- Print or share the PDF

## Share data (owner PIN)
- Export CSV: sales and products, date range
- Open Android share menu

## PIN
- Owner sets 4 to 6 digit PIN on first run
- Wrong PIN 5 times: lock owner section for 5 minutes
- Owner can change PIN after entering current PIN
