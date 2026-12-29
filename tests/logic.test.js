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

test('cash checkout reduces stock, increments bill, change due', () => {
  const s = freshState();
  const cart = [{ code: '0001', qty: 2 }];
  const { sale } = L.checkout(s, cart, { payment: 'cash', cashReceived: 500, now: NOW });
  assert.equal(sale.billNo, 1);
  assert.equal(sale.total, 240);
  assert.equal(sale.changeDue, 260);
  assert.equal(L.findProduct(s, '0001').stock, 8);
  assert.equal(s.nextBill, 2);
  assert.throws(() => L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'cash', cashReceived: 10, now: NOW }), /less than total/);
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
  L.checkout(s, [{ code: '0001', qty: 2 }], { payment: 'cash', cashReceived: 240, now: NOW });
  L.checkout(s, [{ code: '0002', qty: 1 }], { payment: 'upi', now: NOW });
  // old sale outside range
  L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'cash', cashReceived: 120, now: NOW - 40 * 24 * 3600 * 1000 });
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
  const { sale } = L.checkout(s, [{ code: '0001', qty: 2 }], { payment: 'cash', cashReceived: 240, now: NOW });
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
  L.checkout(s, [{ code: '0001', qty: 1 }], { payment: 'cash', cashReceived: 120, now: NOW });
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
