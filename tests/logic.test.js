const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../www/js/logic.js');

const NOW = new Date('2026-12-30T10:30:00').getTime();

function freshState() {
  const s = L.newState('1234', NOW);
  L.addProduct(s, { code: '0001', name: 'Tea Powder 250g', price: 120, costPrice: 90, stock: 10, minStock: 3 });
  L.addProduct(s, { code: '0002', name: 'Sugar 1kg', price: 45, costPrice: 38, stock: 2, minStock: 5 });
  return s;
}

test('PIN format and lockout after 5 wrong attempts', () => {
  assert.equal(L.isValidPinFormat('123'), false);
  assert.equal(L.isValidPinFormat('1234567'), false);
  assert.equal(L.isValidPinFormat('1234'), true);
  const s = freshState();
  for (let i = 0; i < 4; i++) {
    const r = L.verifyPin(s, '9999', NOW);
    assert.equal(r.ok, false);
    assert.equal(r.locked, false);
  }
  const fifth = L.verifyPin(s, '9999', NOW);
  assert.equal(fifth.locked, true);
  assert.equal(L.isLocked(s, NOW + 4 * 60 * 1000), true);
  assert.equal(L.isLocked(s, NOW + 6 * 60 * 1000), false);
  assert.equal(L.verifyPin(s, '1234', NOW + 6 * 60 * 1000).ok, true);
});

test('change PIN requires current PIN', () => {
  const s = freshState();
  assert.equal(L.changePin(s, '0000', '5678', NOW).ok, false);
  assert.equal(L.changePin(s, '1234', '5678', NOW).ok, true);
  assert.equal(L.verifyPin(s, '5678', NOW).ok, true);
});

test('product codes must be unique 4 digits', () => {
  const s = freshState();
  assert.throws(() => L.addProduct(s, { code: '1', name: 'X', price: 1 }), /4 digits/);
  assert.throws(() => L.addProduct(s, { code: '0001', name: 'Dup', price: 1 }), /already exists/);
});

test('cart add, qty, undo and totals', () => {
  const s = freshState();
  const cart = [];
  L.cartAdd(cart, '0001');
  L.cartAdd(cart, '0001');
  L.cartAdd(cart, '0002');
  assert.equal(L.cartLines(cart, s).total, 285);
  L.cartUndoLast(cart, '0002');
  assert.equal(L.cartLines(cart, s).total, 240);
  L.cartSetQty(cart, '0001', 1);
  assert.equal(L.cartLines(cart, s).total, 120);
  L.cartRemove(cart, '0001');
  assert.equal(cart.length, 0);
});

test('v1.2 cash checkout needs no amount received; stock reduces, bill increments', () => {
  const s = freshState();
  const cart = [{ code: '0001', qty: 2 }];
  const { sale } = L.checkout(s, cart, { payment: 'cash', now: NOW });
  assert.equal(sale.billNo, 1);
  assert.equal(sale.total, 240);
  assert.equal(sale.payable, 240);
  assert.equal(sale.grossTotal, 240);
  assert.equal(sale.discount, 0);
  assert.equal(L.findProduct(s, '0001').stock, 8);
  assert.equal(s.nextBill, 2);
});

test('credit checkout requires customer name and builds balance', () => {
  const s = freshState();
  assert.throws(() => L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'credit', now: NOW }), /Customer name/);
  L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'credit', customer: 'Ramesh', now: NOW });
  L.checkout(s, [{ code: '0002', qty: 1 }], { payment: 'credit', customer: 'Ramesh', now: NOW });
  const balances = L.creditBalances(s);
  assert.equal(balances.length, 1);
  assert.equal(balances[0].total, 165);
  assert.equal(balances[0].bills, 2);
});

test('upi checkout records payment type', () => {
  const s = freshState();
  const { sale } = L.checkout(s, [{ code: '0002', qty: 1 }], { payment: 'upi', now: NOW });
  assert.equal(sale.payment, 'upi');
  assert.equal(L.findProduct(s, '0002').stock, 1);
});

test('reports: totals, profit, best sellers, peak hours, low stock', () => {
  const s = freshState();
  L.checkout(s, [{ code: '0001', qty: 2 }], { payment: 'cash', now: NOW });
  L.checkout(s, [{ code: '0002', qty: 1 }], { payment: 'upi', now: NOW });
  // old sale outside range
  L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'cash', now: NOW - 40 * 24 * 3600 * 1000 });
  const r = L.reports(s, 'today', NOW);
  assert.equal(r.count, 2);
  assert.equal(r.totalSales, 285);
  assert.equal(r.byPayment.cash, 240);
  assert.equal(r.byPayment.upi, 45);
  assert.equal(r.profit, 67); // (120-90)*2 + (45-38)*1
  assert.equal(r.bestByQty[0].code, '0001');
  assert.equal(r.peakHours[10].bills, 2);
  assert.ok(r.lowStock.some(p => p.code === '0002'));
});

test('edit sale restores then reapplies stock; delete restores stock', () => {
  const s = freshState();
  const { sale } = L.checkout(s, [{ code: '0001', qty: 2 }], { payment: 'cash', now: NOW });
  assert.equal(L.findProduct(s, '0001').stock, 8);
  L.editSale(s, sale.billNo, { items: [{ code: '0001', qty: 1 }] });
  assert.equal(L.findProduct(s, '0001').stock, 9);
  assert.equal(L.findSale(s, sale.billNo).total, 120);
  L.deleteSale(s, sale.billNo);
  assert.equal(L.findProduct(s, '0001').stock, 10);
  assert.equal(s.sales.length, 0);
});

test('CSV export includes bill and product rows', () => {
  const s = freshState();
  L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'cash', now: NOW });
  const sc = L.salesCsv(s.sales);
  assert.ok(sc.includes('bill_no'));
  assert.ok(sc.includes('Tea Powder 250g'));
  const pc = L.productsCsv(s.products);
  assert.ok(pc.includes('0002'));
  assert.ok(pc.includes('minimum_stock'));
});

test('receipt and credit reminder text', () => {
  const s = freshState();
  const { sale } = L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'credit', customer: 'Asha', now: NOW });
  assert.ok(L.receiptText(sale, 'MyShop').includes('Bill #1'));
  assert.ok(L.creditReminderText('Asha', 120, 'MyShop').includes('₹120.00'));
});

test('v1.1 auto code: no code supplied gets a unique 4-digit code (Rice screenshot case)', () => {
  const s = L.newState('1234', NOW);
  const rice = L.addProduct(s, { name: 'Rice', price: 95, costPrice: 90, stock: 20, minStock: 2 });
  assert.match(rice.code, /^\d{4}$/);
  const sugar = L.addProduct(s, { name: 'Sugar', price: 45, costPrice: 38, stock: 5 });
  assert.match(sugar.code, /^\d{4}$/);
  assert.notEqual(rice.code, sugar.code);
  assert.equal(L.findProduct(s, rice.code).name, 'Rice');
});

test('v1.1 generateUniqueCode retries on collision and pads to 4 digits', () => {
  const s = freshState(); // has 0001, 0002
  const seq = [1, 1, 2, 7];
  let i = 0;
  const code = L.generateUniqueCode(s, () => seq[i++]);
  assert.equal(code, '0007');
  assert.equal(L.generateUniqueCode(L.newState('1234', NOW), () => 42), '0042');
});

test('v1.1 many auto codes stay unique', () => {
  const s = L.newState('1234', NOW);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const p = L.addProduct(s, { name: 'Item ' + i, price: 10, stock: 1 });
    assert.match(p.code, /^\d{4}$/);
    assert.ok(!seen.has(p.code), 'duplicate code ' + p.code);
    seen.add(p.code);
  }
  assert.equal(seen.size, 60);
});

test('v1.1 explicit codes still validated (bad code and duplicate rejected)', () => {
  const s = freshState();
  assert.throws(() => L.addProduct(s, { code: '12', name: 'X', price: 1 }), /4 digits/);
  assert.throws(() => L.addProduct(s, { code: '0001', name: 'Dup', price: 1 }), /already exists/);
});

test('v1.1 searchProducts by name (case-insensitive) and by code', () => {
  const s = freshState();
  assert.deepEqual(L.searchProducts(s, '').length, 0);
  assert.equal(L.searchProducts(s, 'tea')[0].code, '0001');
  assert.equal(L.searchProducts(s, 'SUGAR')[0].code, '0002');
  assert.equal(L.searchProducts(s, '0002')[0].name, 'Sugar 1kg');
  assert.equal(L.searchProducts(s, 'no-such-item').length, 0);
  assert.equal(L.searchProducts(s, 'a', 1).length, 1);
});

test('v1.1 name-search result adds the correct product and price to the bill', () => {
  const s = freshState();
  const hits = L.searchProducts(s, 'sugar');
  assert.equal(hits.length, 1);
  const cart = [];
  L.cartAdd(cart, hits[0].code); // what the search tap does, after the big-price confirm
  const priced = L.cartLines(cart, s);
  assert.equal(priced.lines[0].name, 'Sugar 1kg');
  assert.equal(priced.lines[0].price, 45);
  assert.equal(priced.total, 45);
});

// ---- v1.2 payment simplification + explicit discount impact ----

function hundredState() {
  const s = L.newState('1234', NOW);
  L.addProduct(s, { code: '8014', name: 'Rice', price: 90, costPrice: 80, stock: 5 });
  L.addProduct(s, { code: '9595', name: 'Soap', price: 10, costPrice: 8, stock: 5 });
  return s; // bill of Rice+Soap = 100, item costs = 88
}

test('v1.2 UPI save needs no confirmation tick in logic (payment type alone suffices)', () => {
  const s = freshState();
  const { sale } = L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'upi', now: NOW });
  assert.equal(sale.payment, 'upi');
  assert.equal(sale.payable, 120);
  assert.equal(L.findProduct(s, '0001').stock, 9);
});

test('v1.2 Rs100 bill - Rs10 discount Cash saves payable Rs90; reports show gross/discount/net/profit-after-discount', () => {
  const s = hundredState();
  const { sale } = L.checkout(s, [{ code: '8014', qty: 1 }, { code: '9595', qty: 1 }], { payment: 'cash', discount: 10, now: NOW });
  assert.equal(sale.grossTotal, 100);
  assert.equal(sale.subtotal, 100);
  assert.equal(sale.discount, 10);
  assert.equal(sale.payable, 90);
  assert.equal(sale.total, 90);
  assert.equal(L.findProduct(s, '8014').stock, 4);
  assert.equal(L.findProduct(s, '9595').stock, 4);
  const r = L.reports(s, 'today', NOW);
  assert.equal(r.grossTotal, 100);
  assert.equal(r.discountTotal, 10);
  assert.equal(r.netTotal, 90);
  assert.equal(r.totalSales, 90);
  assert.equal(r.byPayment.cash, 90);
  assert.equal(r.profit, 2); // payable 90 - item costs (80+8)
  const receipt = L.receiptText(sale, 'Shopkit');
  assert.ok(receipt.includes('Total: ₹100.00'));
  assert.ok(receipt.includes('Discount: -₹10.00'));
  assert.ok(receipt.includes('Payable: ₹90.00'));
  assert.ok(!receipt.includes('Received'));
  assert.ok(!receipt.includes('Change'));
});

test('v1.2 credit balance owes net payable after discount (Rs90, not Rs100)', () => {
  const s = hundredState();
  L.checkout(s, [{ code: '8014', qty: 1 }, { code: '9595', qty: 1 }], { payment: 'credit', customer: 'Ramesh', discount: 10, now: NOW });
  const balances = L.creditBalances(s);
  assert.equal(balances.length, 1);
  assert.equal(balances[0].total, 90);
  const r = L.reports(s, 'today', NOW);
  assert.equal(r.byPayment.credit, 90);
  assert.equal(r.grossTotal, 100);
  assert.equal(r.netTotal, 90);
});

test('v1.2 blank and 0 discount leave totals unchanged', () => {
  const s = freshState();
  const a = L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'upi', discount: '', now: NOW }).sale;
  assert.equal(a.discount, 0);
  assert.equal(a.payable, 120);
  assert.equal(a.grossTotal, 120);
  const b = L.checkout(s, [{ code: '0002', qty: 1 }], { payment: 'cash', discount: 0, now: NOW }).sale;
  assert.equal(b.payable, 45);
  const r = L.reports(s, 'today', NOW);
  assert.equal(r.grossTotal, 165);
  assert.equal(r.discountTotal, 0);
  assert.equal(r.netTotal, 165);
  assert.equal(r.profit, 37); // (120-90) + (45-38), no discount effect
});

test('v1.2 discount more than bill total is rejected and nothing is saved or reduced', () => {
  const s = hundredState();
  assert.throws(() => L.checkout(s, [{ code: '8014', qty: 1 }, { code: '9595', qty: 1 }], { payment: 'cash', discount: 101, now: NOW }), /Discount cannot be more than bill total/);
  assert.throws(() => L.checkout(s, [{ code: '8014', qty: 1 }], { payment: 'cash', discount: -5, now: NOW }), /Discount cannot be negative/);
  assert.equal(s.sales.length, 0);
  assert.equal(s.nextBill, 1);
  assert.equal(L.findProduct(s, '8014').stock, 5);
  assert.equal(L.findProduct(s, '9595').stock, 5);
});

test('v1.2 CSV export carries gross, discount and payable fields', () => {
  const s = hundredState();
  L.checkout(s, [{ code: '8014', qty: 1 }, { code: '9595', qty: 1 }], { payment: 'cash', discount: 10, now: NOW });
  const csv = L.salesCsv(s.sales);
  assert.ok(csv.includes('gross_total'));
  assert.ok(csv.includes('discount'));
  assert.ok(csv.includes('payable_total'));
  assert.ok(csv.includes(',100,90,10,90'));
});

test('v1.2 edit sale discount updates payable, gross and reports; stock stays reduced once', () => {
  const s = hundredState();
  const { sale } = L.checkout(s, [{ code: '8014', qty: 1 }, { code: '9595', qty: 1 }], { payment: 'upi', now: NOW });
  assert.equal(L.findProduct(s, '8014').stock, 4);
  L.editSale(s, sale.billNo, { discount: 10 });
  const edited = L.findSale(s, sale.billNo);
  assert.equal(edited.grossTotal, 100);
  assert.equal(edited.discount, 10);
  assert.equal(edited.payable, 90);
  assert.equal(L.findProduct(s, '8014').stock, 4);
  assert.equal(L.findProduct(s, '9595').stock, 4);
  const r = L.reports(s, 'today', NOW);
  assert.equal(r.grossTotal, 100);
  assert.equal(r.discountTotal, 10);
  assert.equal(r.netTotal, 90);
  assert.equal(r.profit, 2);
});

test('v1.2 UI: no UPI tick or cash-received elements, discount field + live payable, auto-scan wiring, discount report labels', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'app.js'), 'utf8');
  assert.ok(!html.includes('upiConfirmed'));
  assert.ok(!html.includes('cashReceived'));
  assert.ok(!html.includes('Cash received'));
  assert.ok(!html.includes('UPI payment received and confirmed'));
  assert.ok(!app.includes('upiConfirmed'));
  assert.ok(!app.includes('cashReceived'));
  assert.ok(html.includes('id="discountAmount"'));
  assert.ok(html.includes('id="cartPayable"'));
  assert.ok(app.includes('updateBillTotals'));
  assert.ok(app.includes('maybeAutoStartScanner'));
  assert.ok(app.includes("cameraFacing = 'user'"));
  assert.ok(app.includes('addProductDirect')); // v1.3: scan/search adds directly, no confirmation pop-up
  assert.ok(app.includes('Gross total (before discount)'));
  assert.ok(app.includes('Total discount given'));
  assert.ok(app.includes('Net total received'));
  assert.ok(app.includes('Profit after discount'));
});

// ---- v1.3 real-phone fixes: label save (FILE_NOTCREATED) + QR direct add ----

test('v1.3 label save: mocked Documents write rejects FILE_NOTCREATED, Cache+Share succeeds', async () => {
  const calls = [];
  const filesystem = {
    writeFile: async (opts) => {
      calls.push(['writeFile', opts.directory, opts.path]);
      if (opts.directory === 'DOCUMENTS') {
        const e = new Error('FILE_NOTCREATED'); e.code = 'FILE_NOTCREATED'; throw e;
      }
      return { uri: 'file:///data/user/0/com.shopkit.app/cache/' + opts.path };
    },
    getUri: async (opts) => {
      calls.push(['getUri', opts.directory, opts.path]);
      return { uri: 'content://com.shopkit.app.fileprovider/cache/' + opts.path };
    }
  };
  let shared = null;
  const share = { share: async (opts) => { shared = opts; } };
  const result = await L.saveFileWithPlugins('shopkit-label-3198-rice.pdf', 'JVBERi0xLjQ=', { filesystem, share, cacheDirectory: 'CACHE' });
  assert.equal(result.ok, true);
  assert.equal(result.method, 'cache-share');
  assert.equal(result.uri, 'content://com.shopkit.app.fileprovider/cache/shopkit-label-3198-rice.pdf');
  // Cache was used; a Documents failure can never block this path.
  assert.ok(calls.some(c => c[0] === 'writeFile' && c[1] === 'CACHE'));
  assert.ok(shared.files.includes(result.uri));
  assert.equal(shared.title, 'shopkit-label-3198-rice.pdf');
});

test('v1.3 label save: share sheet dismissed reports cache-written honestly, not a claimed save', async () => {
  const filesystem = {
    writeFile: async (opts) => ({ uri: 'file:///cache/' + opts.path }),
    getUri: async (opts) => ({ uri: 'content://provider/cache/' + opts.path })
  };
  const share = { share: async () => { throw new Error('Share cancelled'); } };
  const result = await L.saveFileWithPlugins('shopkit-labels.pdf', 'JVBERi0xLjQ=', { filesystem, share, cacheDirectory: 'CACHE' });
  assert.equal(result.ok, true);
  assert.equal(result.method, 'cache-written');
  assert.equal(result.uri, 'content://provider/cache/shopkit-labels.pdf');
  assert.ok(result.shareError.includes('cancelled'));
});

test('v1.3 label/CSV save: cache write failure rejects (no fake success)', async () => {
  const filesystem = { writeFile: async () => { const e = new Error('FILE_NOTCREATED'); throw e; } };
  const share = { share: async () => {} };
  await assert.rejects(
    L.saveFileWithPlugins('shopkit-products.csv', 'YSxj', { filesystem, share, cacheDirectory: 'CACHE' }),
    /FILE_NOTCREATED/);
  await assert.rejects(L.saveFileWithPlugins('x.pdf', 'AA==', {}), /not available/);
});

test('v1.3 QR debounce: same code inside window ignored, different code and later same code accepted', () => {
  assert.equal(L.SCAN_DEBOUNCE_MS, 2000);
  const t0 = 100000;
  assert.equal(L.shouldAcceptScan(null, 0, '3198', t0), true);
  assert.equal(L.shouldAcceptScan('3198', t0, '3198', t0 + 500), false); // still in frame
  assert.equal(L.shouldAcceptScan('3198', t0, '3198', t0 + 1999), false);
  assert.equal(L.shouldAcceptScan('3198', t0, '6646', t0 + 500), true); // next product
  assert.equal(L.shouldAcceptScan('3198', t0, '3198', t0 + 2000), true); // intentional rescan
  assert.equal(L.shouldAcceptScan('3198', t0, '', t0 + 10), false);
});

test('v1.3 direct add: scanned/search product goes straight to bill at its price, qty increments', () => {
  const s = hundredState(); // Rice 8014 Rs90, Soap 9595 Rs10
  const cart = [];
  L.cartAdd(cart, '8014'); // what a scan detect / search tap now does directly (no confirmation)
  L.cartAdd(cart, '8014');
  const priced = L.cartLines(cart, s);
  assert.equal(priced.lines[0].name, 'Rice');
  assert.equal(priced.lines[0].qty, 2);
  assert.equal(priced.total, 180);
});

test('v1.3 UI: no scan confirmation pop-up, scanner keeps running, Cache+Share helper wired, no public-Documents write', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'app.js'), 'utf8');
  assert.ok(!app.includes('showProductConfirm'));
  assert.ok(!app.includes('scanAddBtn'));
  assert.ok(!app.includes('showScannedProduct'));
  assert.ok(!app.includes('DOCUMENTS'));
  assert.ok(app.includes('addProductDirect'));
  assert.ok(app.includes('handleScan'));
  assert.ok(app.includes('shouldAcceptScan'));
  assert.ok(app.includes('saveFileWithPlugins'));
  assert.ok(app.includes("CapacitorDirectory.CACHE"));
  assert.ok(app.includes('cache-share'));
  assert.ok(app.includes("toast('Added: '"));
  assert.ok(html.includes('added straight to the bill automatically'));
  assert.ok(html.includes('no pop-up screen'));
  assert.ok(!html.includes('then tap “Add to Bill”'));
});
