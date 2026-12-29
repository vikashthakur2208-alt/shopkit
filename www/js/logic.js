/*
 * Shopkit pure business logic (no DOM, no storage).
 * Used by www/js/app.js in the browser and by tests/logic.test.js in Node.
 * Money is in rupees (numbers, rounded to 2 decimals).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.ShopkitLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_PIN_ATTEMPTS = 5;
  var LOCK_MINUTES = 5;

  function round2(n) {
    var v = Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    return Object.is(v, -0) ? 0 : v;
  }
  function isValidCode(code) {
    return typeof code === 'string' && /^\d{4}$/.test(code.trim());
  }
  function isValidPinFormat(pin) {
    return typeof pin === 'string' && /^\d{4,6}$/.test(pin);
  }
  // Local PIN lock only (offline shop phone). Fast hash so the raw PIN is
  // not stored plain; NOT strong encryption - a 4-6 digit PIN can be
  // brute-forced by anyone with full access to the phone storage.
  function hashPin(pin, salt) {
    var str = String(salt == null ? 'shopkit' : salt) + ':' + String(pin);
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }

  function newState(pin, nowMs) {
    if (!isValidPinFormat(pin)) throw new Error('PIN must be 4 to 6 digits');
    var salt = 's' + Math.floor(nowMs || Date.now()).toString(36) + Math.floor(Math.random() * 1e9).toString(36);
    return {
      version: 1,
      pinSalt: salt,
      pinHash: hashPin(pin, salt),
      pinAttempts: 0,
      lockUntil: 0,
      nextBill: 1,
      products: [],
      sales: [],
      settings: { lowStockAlerts: true, shopName: 'Shopkit' }
    };
  }

  function isLocked(state, nowMs) {
    var now = nowMs || Date.now();
    return !!(state && state.lockUntil && state.lockUntil > now);
  }

  function verifyPin(state, pin, nowMs) {
    var now = nowMs || Date.now();
    if (isLocked(state, now)) {
      return { ok: false, locked: true, retryAfterSec: Math.ceil((state.lockUntil - now) / 1000) };
    }
    if (state.lockUntil && state.lockUntil <= now) { state.lockUntil = 0; state.pinAttempts = 0; }
    if (hashPin(pin, state.pinSalt) === state.pinHash) {
      state.pinAttempts = 0;
      return { ok: true };
    }
    state.pinAttempts = (state.pinAttempts || 0) + 1;
    if (state.pinAttempts >= MAX_PIN_ATTEMPTS) {
      state.lockUntil = now + LOCK_MINUTES * 60 * 1000;
      state.pinAttempts = 0;
      return { ok: false, locked: true, retryAfterSec: LOCK_MINUTES * 60 };
    }
    return { ok: false, locked: false, attemptsLeft: MAX_PIN_ATTEMPTS - state.pinAttempts };
  }

  function changePin(state, currentPin, newPin, nowMs) {
    if (!isValidPinFormat(newPin)) throw new Error('New PIN must be 4 to 6 digits');
    var v = verifyPin(state, currentPin, nowMs);
    if (!v.ok) return v;
    var salt = 's' + Math.floor(nowMs || Date.now()).toString(36) + Math.floor(Math.random() * 1e9).toString(36);
    state.pinSalt = salt;
    state.pinHash = hashPin(newPin, salt);
    return { ok: true };
  }

  function findProduct(state, code) {
    var c = String(code == null ? '' : code).trim();
    for (var i = 0; i < state.products.length; i++) {
      if (state.products[i].code === c) return state.products[i];
    }
    return null;
  }

  // Auto 4-digit code for a NEW product: random, exactly 4 digits, never a
  // code already used. The shopkeeper never types or generates it (v1.1).
  function generateUniqueCode(state, randomInt) {
    var used = {};
    (state.products || []).forEach(function (pr) { used[pr.code] = true; });
    var rand = typeof randomInt === 'function' ? randomInt : function () { return Math.floor(Math.random() * 10000); };
    for (var i = 0; i < 1000; i++) {
      var n = Number(rand());
      if (!isFinite(n)) continue;
      var c = String(Math.floor(Math.abs(n)) % 10000).padStart(4, '0');
      if (!used[c]) return c;
    }
    for (var j = 0; j < 10000; j++) {
      var cc = String(j).padStart(4, '0');
      if (!used[cc]) return cc;
    }
    throw new Error('No 4-digit codes left for a new product');
  }

  // Billing name search (v1.1): case-insensitive match on name, or on code
  // if the cashier typed digits. Empty query returns no hits.
  function searchProducts(state, query, limit) {
    var q = String(query == null ? '' : query).trim().toLowerCase();
    if (!q) return [];
    var max = (limit == null || !isFinite(Number(limit)) || Number(limit) < 1) ? 8 : Math.floor(Number(limit));
    return (state.products || []).filter(function (pr) {
      return pr.name.toLowerCase().indexOf(q) >= 0 || pr.code.indexOf(q) >= 0;
    }).slice(0, max);
  }

  function numOrErr(v, label) {
    var n = Number(v);
    if (!isFinite(n)) throw new Error(label + ' must be a number');
    return n;
  }

  function addProduct(state, p) {
    if (!p) throw new Error('Product details required');
    var code = String(p.code == null ? '' : p.code).trim();
    if (!code) code = generateUniqueCode(state); // v1.1: auto random unique code, no manual entry
    if (!isValidCode(code)) throw new Error('QR code must be exactly 4 digits');
    if (findProduct(state, code)) throw new Error('QR code ' + code + ' already exists');
    var name = String(p.name == null ? '' : p.name).trim();
    if (!name) throw new Error('Product name required');
    var price = round2(numOrErr(p.price, 'Price'));
    var costPrice = p.costPrice == null || p.costPrice === '' ? 0 : round2(numOrErr(p.costPrice, 'Cost price'));
    var stock = Math.floor(numOrErr(p.stock == null || p.stock === '' ? 0 : p.stock, 'Stock'));
    if (price < 0 || costPrice < 0) throw new Error('Price and cost price cannot be negative');
    if (stock < 0) throw new Error('Stock cannot be negative');
    var minStock = (p.minStock == null || p.minStock === '') ? null : Math.floor(numOrErr(p.minStock, 'Minimum stock'));
    if (minStock != null && minStock < 0) throw new Error('Minimum stock cannot be negative');
    var product = { code: code, name: name, price: price, costPrice: costPrice, stock: stock, minStock: minStock };
    state.products.push(product);
    return product;
  }

  function updateProduct(state, code, patch) {
    var product = findProduct(state, code);
    if (!product) throw new Error('Product not found: ' + code);
    patch = patch || {};
    if (patch.name != null) {
      var name = String(patch.name).trim();
      if (!name) throw new Error('Product name required');
      product.name = name;
    }
    if (patch.price != null && patch.price !== '') {
      product.price = round2(numOrErr(patch.price, 'Price'));
      if (product.price < 0) throw new Error('Price cannot be negative');
    }
    if (patch.costPrice != null && patch.costPrice !== '') {
      product.costPrice = round2(numOrErr(patch.costPrice, 'Cost price'));
      if (product.costPrice < 0) throw new Error('Cost price cannot be negative');
    }
    if (patch.stock != null && patch.stock !== '') {
      product.stock = Math.floor(numOrErr(patch.stock, 'Stock'));
    }
    if ('minStock' in patch) {
      product.minStock = (patch.minStock == null || patch.minStock === '') ? null : Math.floor(numOrErr(patch.minStock, 'Minimum stock'));
    }
    return product;
  }

  function deleteProduct(state, code) {
    var before = state.products.length;
    state.products = state.products.filter(function (p) { return p.code !== String(code).trim(); });
    return state.products.length !== before;
  }

  function lowStockList(state) {
    return state.products.filter(function (p) { return p.minStock != null && p.stock < p.minStock; });
  }

  // ---- Cart: array of {code, qty}. Functions mutate and return the cart. ----
  function cartAdd(cart, code) {
    var c = String(code == null ? '' : code).trim();
    if (!isValidCode(c)) throw new Error('QR code must be exactly 4 digits');
    for (var i = 0; i < cart.length; i++) {
      if (cart[i].code === c) { cart[i].qty += 1; return cart; }
    }
    cart.push({ code: c, qty: 1 });
    return cart;
  }
  function cartSetQty(cart, code, qty) {
    var c = String(code).trim();
    var q = Math.floor(Number(qty));
    if (!isFinite(q) || q < 0) throw new Error('Quantity must be 0 or more');
    for (var i = cart.length - 1; i >= 0; i--) {
      if (cart[i].code === c) {
        if (q === 0) cart.splice(i, 1); else cart[i].qty = q;
      }
    }
    return cart;
  }
  function cartRemove(cart, code) { return cartSetQty(cart, code, 0); }
  function cartUndoLast(cart, lastCode) {
    if (!lastCode) return cart;
    for (var i = 0; i < cart.length; i++) {
      if (cart[i].code === lastCode) {
        cart[i].qty -= 1;
        if (cart[i].qty <= 0) cart.splice(i, 1);
        break;
      }
    }
    return cart;
  }
  function cartLines(cart, state) {
    var lines = [], subtotal = 0;
    cart.forEach(function (item) {
      var p = findProduct(state, item.code);
      if (!p) throw new Error('Unknown product code: ' + item.code);
      var lineTotal = round2(p.price * item.qty);
      lines.push({ code: p.code, name: p.name, price: p.price, costPrice: p.costPrice, stock: p.stock, qty: item.qty, lineTotal: lineTotal });
      subtotal = round2(subtotal + lineTotal);
    });
    return { lines: lines, subtotal: subtotal, total: subtotal };
  }

  // Payable amount of a saved sale (v1.2): amount after discount.
  // Older v1.0/v1.1 sales have no payable field; their total was the
  // full amount, so fall back to total.
  function salePayable(sale) {
    if (!sale) return 0;
    if (sale.payable != null && isFinite(Number(sale.payable))) return round2(sale.payable);
    return round2(sale.total || 0);
  }

  // Gross amount of a saved sale (v1.2): before discount.
  function saleGross(sale) {
    if (!sale) return 0;
    if (sale.grossTotal != null && isFinite(Number(sale.grossTotal))) return round2(sale.grossTotal);
    if (sale.subtotal != null && isFinite(Number(sale.subtotal))) return round2(sale.subtotal);
    return round2(salePayable(sale) + (sale.discount || 0));
  }

  function checkout(state, cart, opts) {
    opts = opts || {};
    if (!cart || !cart.length) throw new Error('Cart is empty');
    var payment = opts.payment;
    if (['cash', 'upi', 'credit'].indexOf(payment) < 0) throw new Error('Payment must be Cash, UPI or Credit');
    var customer = String(opts.customer == null ? '' : opts.customer).trim();
    if (payment === 'credit' && !customer) throw new Error('Customer name required for Credit payment');
    var priced = cartLines(cart, state);
    var grossTotal = priced.total;
    // v1.2: optional Discount (rupees). Blank/0 = no discount, never
    // compulsory and never blocks saving. Cash and UPI need no extra
    // received-amount or confirmation step any more.
    var discount = 0;
    if (opts.discount != null && opts.discount !== '') {
      discount = round2(numOrErr(opts.discount, 'Discount'));
      if (discount < 0) throw new Error('Discount cannot be negative');
    }
    if (discount > grossTotal) throw new Error('Discount cannot be more than bill total ' + formatINR(grossTotal));
    var payable = round2(grossTotal - discount);
    var now = opts.now || Date.now();
    var warnings = [];
    var items = priced.lines.map(function (l) {
      if (l.qty > l.stock) warnings.push(l.name + ' sold more than stock (' + l.qty + ' > ' + l.stock + ')');
      return { code: l.code, name: l.name, price: l.price, costPrice: l.costPrice, qty: l.qty, lineTotal: l.lineTotal };
    });
    items.forEach(function (it) {
      var pr = findProduct(state, it.code);
      pr.stock = pr.stock - it.qty;
    });
    var sale = {
      billNo: state.nextBill,
      ts: now,
      items: items,
      subtotal: priced.subtotal,
      grossTotal: grossTotal,
      discount: discount,
      payable: payable,
      total: payable,
      payment: payment,
      customer: customer
    };
    state.nextBill += 1;
    state.sales.push(sale);
    return { sale: sale, warnings: warnings };
  }

  function applyStock(state, items, sign) {
    items.forEach(function (it) {
      var p = findProduct(state, it.code);
      if (p) p.stock = p.stock + sign * it.qty;
    });
  }

  function findSale(state, billNo) {
    for (var i = 0; i < state.sales.length; i++) {
      if (state.sales[i].billNo === Number(billNo)) return state.sales[i];
    }
    return null;
  }

  function editSale(state, billNo, patch) {
    var sale = findSale(state, billNo);
    if (!sale) throw new Error('Sale not found: ' + billNo);
    patch = patch || {};
    var payment = patch.payment || sale.payment;
    if (['cash', 'upi', 'credit'].indexOf(payment) < 0) throw new Error('Payment must be Cash, UPI or Credit');
    var customer = patch.customer != null ? String(patch.customer).trim() : sale.customer;
    if (payment === 'credit' && !customer) throw new Error('Customer name required for Credit payment');
    var newItemsInput = patch.items || sale.items.map(function (it) { return { code: it.code, qty: it.qty }; });
    if (!newItemsInput.length) throw new Error('Sale must have at least one item');
    var priced = cartLines(newItemsInput.map(function (it) { return { code: String(it.code).trim(), qty: Math.floor(Number(it.qty)) }; }), state);
    // v1.2 optional discount: omitted patch field keeps the saved
    // discount; blank/0 means no discount.
    var discount = sale.discount || 0;
    if ('discount' in patch) {
      discount = (patch.discount == null || patch.discount === '') ? 0 : round2(numOrErr(patch.discount, 'Discount'));
      if (discount < 0) throw new Error('Discount cannot be negative');
    }
    if (discount > priced.total) throw new Error('Discount cannot be more than bill total ' + formatINR(priced.total));
    var payable = round2(priced.total - discount);
    applyStock(state, sale.items, +1);
    var newItems = priced.lines.map(function (l) {
      return { code: l.code, name: l.name, price: l.price, costPrice: l.costPrice, qty: l.qty, lineTotal: l.lineTotal };
    });
    applyStock(state, newItems, -1);
    sale.items = newItems;
    sale.subtotal = priced.subtotal;
    sale.grossTotal = priced.total;
    sale.discount = discount;
    sale.payable = payable;
    sale.total = payable;
    sale.payment = payment;
    sale.customer = customer;
    delete sale.cashReceived;
    delete sale.changeDue;
    return sale;
  }

  function deleteSale(state, billNo) {
    var sale = findSale(state, billNo);
    if (!sale) throw new Error('Sale not found: ' + billNo);
    applyStock(state, sale.items, +1);
    state.sales = state.sales.filter(function (s) { return s.billNo !== sale.billNo; });
    return true;
  }

  function startOfDayMs(ts) {
    var d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function salesInRange(state, range, nowMs) {
    var now = nowMs || Date.now();
    var start;
    if (range === 'today') start = startOfDayMs(now);
    else if (range === 'week') start = startOfDayMs(now) - 6 * 24 * 60 * 60 * 1000;
    else if (range === 'month') start = startOfDayMs(now) - 29 * 24 * 60 * 60 * 1000;
    else start = 0;
    return state.sales.filter(function (s) { return s.ts >= start && s.ts <= now + 24 * 60 * 60 * 1000; });
  }

  function creditBalances(state) {
    var by = {};
    state.sales.forEach(function (s) {
      if (s.payment !== 'credit') return;
      var name = s.customer || '(no name)';
      if (!by[name]) by[name] = { customer: name, total: 0, bills: 0 };
      by[name].total = round2(by[name].total + salePayable(s));
      by[name].bills += 1;
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.total - a.total; });
  }

  function reports(state, range, nowMs) {
    var sales = salesInRange(state, range, nowMs);
    var byPayment = { cash: 0, upi: 0, credit: 0 };
    var profit = 0;
    var discountTotal = 0;
    var profitByItem = {}, qtyByItem = {}, amountByItem = {};
    var peakHours = [];
    for (var h = 0; h < 24; h++) peakHours.push({ hour: h, bills: 0, amount: 0 });
    var totalSales = 0;
    var grossTotal = 0;
    sales.forEach(function (s) {
      var payable = salePayable(s);
      var discount = s.discount != null ? round2(s.discount) : 0;
      discountTotal = round2(discountTotal + discount);
      grossTotal = round2(grossTotal + saleGross(s));
      totalSales = round2(totalSales + payable);
      byPayment[s.payment] = round2((byPayment[s.payment] || 0) + payable);
      var hr = new Date(s.ts).getHours();
      peakHours[hr].bills += 1;
      peakHours[hr].amount = round2(peakHours[hr].amount + payable);
      var costTotal = 0;
      s.items.forEach(function (it) { costTotal = round2(costTotal + it.costPrice * it.qty); });
      // v1.2 profit: amount actually payable minus item costs.
      profit = round2(profit + round2(payable - costTotal));
      s.items.forEach(function (it) {
        var grossProfit = round2((it.price - it.costPrice) * it.qty);
        var share = s.subtotal ? (it.lineTotal / s.subtotal) : (s.items.length ? 1 / s.items.length : 0);
        var itemProfit = round2(grossProfit - discount * share);
        var key = it.code + '|' + it.name;
        profitByItem[key] = round2((profitByItem[key] || 0) + itemProfit);
        qtyByItem[key] = (qtyByItem[key] || 0) + it.qty;
        amountByItem[key] = round2((amountByItem[key] || 0) + it.lineTotal);
      });
    });
    function toList(map) {
      return Object.keys(map).map(function (k) {
        var parts = k.split('|');
        return { code: parts[0], name: parts.slice(1).join('|'), value: map[k] };
      }).sort(function (a, b) { return b.value - a.value; });
    }
    return {
      range: range || 'all',
      count: sales.length,
      totalSales: totalSales,
      grossTotal: grossTotal,
      netTotal: totalSales,
      byPayment: byPayment,
      profit: profit,
      discountTotal: discountTotal,
      profitByItem: toList(profitByItem),
      bestByQty: toList(qtyByItem).slice(0, 5),
      bestByAmount: toList(amountByItem).slice(0, 5),
      peakHours: peakHours,
      lowStock: lowStockList(state),
      creditBalances: creditBalances(state),
      sales: sales
    };
  }

  function csvEscape(v) {
    var s = String(v == null ? '' : v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function salesCsv(sales) {
    var rows = [['bill_no', 'date', 'time', 'payment', 'customer', 'code', 'item', 'qty', 'price', 'cost_price', 'line_total', 'gross_total', 'sale_total', 'discount', 'payable_total']];
    (sales || []).forEach(function (s) {
      var d = new Date(s.ts);
      var date = d.toISOString().slice(0, 10);
      var time = d.toTimeString().slice(0, 8);
      s.items.forEach(function (it) {
        rows.push([s.billNo, date, time, s.payment, s.customer || '', it.code, it.name, it.qty, it.price, it.costPrice, it.lineTotal, saleGross(s), salePayable(s), s.discount || 0, salePayable(s)].map(csvEscape).join(','));
      });
    });
    return rows.join('\n');
  }
  function productsCsv(products) {
    var rows = [['code', 'name', 'price', 'cost_price', 'stock', 'minimum_stock']];
    (products || []).forEach(function (p) {
      rows.push([p.code, p.name, p.price, p.costPrice, p.stock, p.minStock == null ? '' : p.minStock].map(csvEscape).join(','));
    });
    return rows.join('\n');
  }

  function formatINR(n) {
    return '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function receiptText(sale, shopName) {
    var lines = [shopName || 'Shopkit', 'Bill #' + sale.billNo, new Date(sale.ts).toLocaleString('en-IN')];
    sale.items.forEach(function (it) {
      lines.push(it.name + ' (' + it.code + ') x' + it.qty + ' = ' + formatINR(it.lineTotal));
    });
    var discount = sale.discount != null ? round2(sale.discount) : 0;
    var payable = salePayable(sale);
    if (discount > 0) {
      lines.push('Total: ' + formatINR(saleGross(sale)));
      lines.push('Discount: -' + formatINR(discount));
      lines.push('Payable: ' + formatINR(payable));
    } else {
      lines.push('Total: ' + formatINR(payable));
    }
    lines.push('Payment: ' + sale.payment.toUpperCase());
    if (sale.payment === 'credit') lines.push('Customer: ' + sale.customer);
    return lines.join(String.fromCharCode(10));
  }
  function creditReminderText(customer, balance, shopName) {
    return 'Hello ' + customer + ', reminder from ' + (shopName || 'Shopkit') + ': your credit balance is ' + formatINR(balance) + '. Please visit the shop to settle. Thank you.';
  }

  // ---- v1.3: QR direct-add debounce guard ----
  // The same QR label held in front of the camera fires detections many
  // times per second. A known code must add ONCE, then stay ignored for
  // SCAN_DEBOUNCE_MS so one label cannot add repeatedly. A different code
  // is always accepted; the same code is accepted again after the window.
  var SCAN_DEBOUNCE_MS = 2000;
  function shouldAcceptScan(lastCode, lastTimeMs, code, nowMs, windowMs) {
    var win = (windowMs != null ? windowMs : SCAN_DEBOUNCE_MS);
    if (!code) return false;
    if (lastCode !== code) return true;
    return (nowMs || Date.now()) - (lastTimeMs || 0) >= win;
  }

  // ---- v1.3: reliable label/CSV save on Android 15 ----
  // Root cause of "Phone save failed: FILE_NOTCREATED": v1.1/v1.2 wrote to
  // Directory.DOCUMENTS (public Documents). On Android 13+ scoped storage
  // that write is rejected for a normal app, so the file was never created.
  // Fix: write to Directory.CACHE (app-private cache, always writable with
  // no storage permission), resolve a sharable URI via getUri (FileProvider
  // content URI), then open the native Share sheet with that file so the
  // owner can Save to phone / Print / send on WhatsApp from the phone menu.
  // Documents/MediaStore is never touched, so its rejection cannot block
  // this path. deps: { filesystem, share, cacheDirectory }
  // Resolves: { ok:true, method:'cache-share', uri } when the share sheet
  // completed; { ok:true, method:'cache-written', uri, shareError } when the
  // file was written but the share sheet was dismissed/failed (caller must
  // say so honestly instead of claiming a save). Rejects only when the
  // cache write itself fails or no plugin is available.
  function saveFileWithPlugins(filename, dataBase64, deps) {
    deps = deps || {};
    var fs = deps.filesystem;
    var share = deps.share || null;
    var cacheDir = deps.cacheDirectory || 'CACHE';
    if (!fs || typeof fs.writeFile !== 'function') {
      return Promise.reject(new Error('Phone file saver is not available in this build'));
    }
    return Promise.resolve(fs.writeFile({ path: filename, data: dataBase64, directory: cacheDir })).then(function (written) {
      var uri = (written && written.uri) || null;
      var uriPromise = Promise.resolve(uri);
      if (typeof fs.getUri === 'function') {
        uriPromise = Promise.resolve(fs.getUri({ directory: cacheDir, path: filename }))
          .then(function (r) { return (r && r.uri) || uri; })
          .catch(function () { return uri; });
      }
      return uriPromise.then(function (finalUri) {
        uri = finalUri;
        if (!share || typeof share.share !== 'function') {
          return { ok: true, method: 'cache-written', uri: uri, shareError: 'share unavailable' };
        }
        var shareOpts = { title: filename, dialogTitle: 'Save or share file' };
        if (uri) { shareOpts.files = [uri]; shareOpts.url = uri; }
        return Promise.resolve(share.share(shareOpts)).then(function () {
          return { ok: true, method: 'cache-share', uri: uri };
        }).catch(function (e) {
          return { ok: true, method: 'cache-written', uri: uri, shareError: (e && e.message) || String(e) };
        });
      });
    });
  }

  return {
    MAX_PIN_ATTEMPTS: MAX_PIN_ATTEMPTS,
    LOCK_MINUTES: LOCK_MINUTES,
    round2: round2,
    isValidCode: isValidCode,
    isValidPinFormat: isValidPinFormat,
    hashPin: hashPin,
    newState: newState,
    isLocked: isLocked,
    verifyPin: verifyPin,
    changePin: changePin,
    findProduct: findProduct,
    generateUniqueCode: generateUniqueCode,
    searchProducts: searchProducts,
    addProduct: addProduct,
    updateProduct: updateProduct,
    deleteProduct: deleteProduct,
    lowStockList: lowStockList,
    cartAdd: cartAdd,
    cartSetQty: cartSetQty,
    cartRemove: cartRemove,
    cartUndoLast: cartUndoLast,
    cartLines: cartLines,
    checkout: checkout,
    salePayable: salePayable,
    saleGross: saleGross,
    editSale: editSale,
    deleteSale: deleteSale,
    findSale: findSale,
    salesInRange: salesInRange,
    creditBalances: creditBalances,
    reports: reports,
    salesCsv: salesCsv,
    productsCsv: productsCsv,
    formatINR: formatINR,
    receiptText: receiptText,
    creditReminderText: creditReminderText,
    SCAN_DEBOUNCE_MS: SCAN_DEBOUNCE_MS,
    shouldAcceptScan: shouldAcceptScan,
    saveFileWithPlugins: saveFileWithPlugins
  };
});
