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
