/* Shopkit UI. All data stays in localStorage on this phone. */
(function () {
  'use strict';
  var L = window.ShopkitLogic;
  var KEY = 'shopkit_v1';
  var state = null;
  var cart = [];
  var lastAdded = null;
  var ownerUnlocked = false; // memory only; resets every app start (cashier mode)
  var currentPayment = 'cash';
  var reportRange = 'today';
  var currentView = 'bill';
  var scanner = null;
  var scannerBlocked = false; // true only after user taps Stop or camera permission fails; auto-start respects it
  var confirmOpen = false; // a product/PIN modal is open: ignore further camera detections until it closes
  var cameraFacing = 'user'; // FRONT camera by default (Vikash requirement 30 Dec 2026); cashier can switch to rear 'environment'
  var lastSale = null;
  var pendingOwnerAction = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.add('hidden'); }, 3400);
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('Save failed: phone storage full or blocked'); }
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.pinHash || !Array.isArray(s.products) || !Array.isArray(s.sales)) return null;
      if (!s.settings) s.settings = { lowStockAlerts: true, shopName: 'Shopkit' };
      if (!s.nextBill) s.nextBill = (s.sales.length ? Math.max.apply(null, s.sales.map(function (x) { return x.billNo; })) + 1 : 1);
      return s;
    } catch (e) { return null; }
  }
  function money(n) { return L.formatINR(n); }

  // ---------- Modal ----------
  function showModal(html) { confirmOpen = true; $('modalBody').innerHTML = html; $('modal').classList.remove('hidden'); }
  function closeModal() { confirmOpen = false; $('modal').classList.add('hidden'); $('modalBody').innerHTML = ''; }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) closeModal(); });

  // ---------- Owner PIN ----------
  function pinPromptHtml(title) {
    return '<h2>' + esc(title) + '</h2>' +
      '<p class="muted">Owner PIN required. Cashiers can bill, take payment, share receipts and view the credit list without PIN.</p>' +
      '<label>Owner PIN<input id="modalPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></label>' +
      '<p id="modalPinMsg" class="warn"></p>' +
      '<button id="modalPinBtn" class="btn primary big full">Unlock</button>' +
      '<button id="modalCancelBtn" class="btn full">Cancel</button>';
  }
  function tryUnlock(pin, msgEl) {
    var r = L.verifyPin(state, pin, Date.now());
    save();
    if (r.ok) { ownerUnlocked = true; updateOwnerUI(); return true; }
    if (msgEl) {
      msgEl.textContent = r.locked
        ? 'Too many wrong PINs. Owner section locked for ' + Math.ceil((r.retryAfterSec || 300) / 60) + ' minutes.'
        : 'Wrong PIN. ' + (r.attemptsLeft != null ? r.attemptsLeft + ' attempts left before lock.' : '');
    }
    return false;
  }
  function requireOwner(actionName, cb) {
    if (ownerUnlocked) { cb(); return; }
    pendingOwnerAction = cb;
    showModal(pinPromptHtml(actionName));
    $('modalCancelBtn').onclick = closeModal;
    $('modalPinBtn').onclick = function () {
      if (tryUnlock($('modalPin').value, $('modalPinMsg'))) {
        closeModal();
        var act = pendingOwnerAction; pendingOwnerAction = null;
        if (act) act();
      }
    };
  }
  function updateOwnerUI() {
    $('ownerBadge').textContent = ownerUnlocked ? 'Owner unlocked' : 'Cashier mode';
    $('settingsOwnerState').textContent = ownerUnlocked ? 'unlocked' : 'locked';
    $('settingsUnlockBtn').textContent = ownerUnlocked ? 'Lock Owner Section' : 'Unlock Owner Section';
    var locked = L.isLocked(state, Date.now());
    $('reportsLock').classList.toggle('hidden', ownerUnlocked);
    $('reportsContent').classList.toggle('hidden', !ownerUnlocked);
    if (locked && !ownerUnlocked) {
      $('reportsLockMsg').textContent = 'Owner section locked for ' + Math.ceil((state.lockUntil - Date.now()) / 60000) + ' minute(s) after too many wrong PINs.';
    } else if (ownerUnlocked) {
      $('reportsLockMsg').textContent = '';
    }
  }

  // ---------- Navigation ----------
  function showView(name) {
    currentView = name;
    ['bill', 'products', 'labels', 'reports', 'settings'].forEach(function (v) {
      $('view-' + v).classList.toggle('hidden', v !== name);
    });
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === name);
    });
    if (name === 'bill') { renderCart(); renderCreditList($('creditListBill')); maybeAutoStartScanner(); }
    else { stopScanner(); }
    if (name === 'products') renderProducts();
    if (name === 'labels') renderLabels();
    if (name === 'reports') { updateOwnerUI(); if (ownerUnlocked) renderReports(); }
    if (name === 'settings') renderSettings();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.addEventListener('click', function () { showView(b.getAttribute('data-view')); });
  });

  // ---------- Header ----------
  function renderHeader() {
    $('shopNameTitle').textContent = (state.settings && state.settings.shopName) || 'Shopkit';
    $('nextBillNo').textContent = state.nextBill;
    updateOwnerUI();
  }

  // ---------- Bill / cart ----------
  function cartTotal() {
    try { return L.cartLines(cart, state).total; } catch (e) { return 0; }
  }
  function renderCart() {
    var box = $('cartList');
    if (!cart.length) {
      box.innerHTML = '<p class="muted">No items yet. Scan a product to start.</p>';
    } else {
      var priced = L.cartLines(cart, state);
      box.innerHTML = priced.lines.map(function (l) {
        return '<div class="cart-item"><div class="item-top"><span>' + esc(l.name) + ' <span class="chip">' + esc(l.code) + '</span></span>' +
          '<span>' + money(l.lineTotal) + '</span></div>' +
          '<div class="muted small">' + money(l.price) + ' each · stock ' + l.stock + '</div>' +
          '<div class="qty-row">' +
          '<button class="qty-btn" data-act="dec" data-code="' + esc(l.code) + '">−</button>' +
          '<span class="qty-num">' + l.qty + '</span>' +
          '<button class="qty-btn" data-act="inc" data-code="' + esc(l.code) + '">+</button>' +
          '<button class="btn small danger" data-act="remove" data-code="' + esc(l.code) + '">Remove</button>' +
          '</div></div>';
      }).join('');
    }
    $('undoBtn').disabled = !lastAdded;
    updateBillTotals();
    box.querySelectorAll('button[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-code'), act = btn.getAttribute('data-act');
        var item = cart.find(function (c) { return c.code === code; });
        if (!item) return;
        if (act === 'inc') L.cartSetQty(cart, code, item.qty + 1);
        if (act === 'dec') L.cartSetQty(cart, code, item.qty - 1);
        if (act === 'remove') { L.cartRemove(cart, code); if (lastAdded === code) lastAdded = null; }
        renderCart();
      });
    });
  }
  // v1.2 live totals: Payable = Total - Discount, updated as the
  // discount is typed (and whenever the cart changes). Blank/0 discount
  // leaves payable equal to the total. An over-large discount shows a
  // clear warning here and is rejected again on Save Bill.
  function getBillDiscount() {
    var el = $('discountAmount');
    if (!el) return 0;
    var v = parseFloat(el.value || '0');
    return isFinite(v) ? L.round2(v) : 0;
  }
  function updateBillTotals() {
    var total = cartTotal();
    var discount = getBillDiscount();
    var msg = $('discountMsg');
    var shown = discount;
    if (discount < 0) {
      if (msg) msg.textContent = 'Discount cannot be negative';
      shown = 0;
    } else if (discount > total && total > 0) {
      if (msg) msg.textContent = 'Discount cannot be more than bill total ' + money(total);
    } else if (msg) {
      msg.textContent = '';
    }
    $('cartTotal').textContent = money(total);
    $('discountRow').classList.toggle('hidden', !(shown > 0));
    $('cartDiscount').textContent = '-' + money(shown);
    $('cartPayable').textContent = money(Math.max(0, L.round2(total - shown)));
  }
  function addByCode(rawCode) {
    var code = String(rawCode || '').trim();
    var m = code.match(/\d{4}/);
    if (m && code.length > 4) code = m[0];
    if (!L.isValidCode(code)) { toast('Code must be exactly 4 digits. Got: ' + rawCode); return; }
    var product = L.findProduct(state, code);
    if (!product) {
      showModal('<h2>Unknown QR code ' + esc(code) + '</h2>' +
        '<p class="muted">This code is not in products yet. Only the owner (with PIN) can add it.</p>' +
        '<button id="unknownAddBtn" class="btn primary big full">Owner: Add Product ' + esc(code) + '</button>' +
        '<button id="unknownCancelBtn" class="btn full">Cancel</button>');
      $('unknownCancelBtn').onclick = closeModal;
      $('unknownAddBtn').onclick = function () {
        closeModal();
        requireOwner('Add new product', function () { openProductForm(null, code); });
      };
      return;
    }
    L.cartAdd(cart, code);
    lastAdded = code;
    $('lastSalePanel').classList.add('hidden');
    renderCart();
    toast(product.name + ' added');
  }

  // Scanner (html5-qrcode vendored; works offline once libraries are bundled)
  // Vikash requirement: FRONT camera by default, switchable to rear camera.
  // After a successful scan the product name + price are shown LARGE on
  // screen first; the item goes into the bill only after the cashier taps
  // "Add to Bill".
  function updateCameraBtn() {
    var b = $('switchCameraBtn');
    if (b) b.textContent = cameraFacing === 'user' ? 'Switch to rear camera' : 'Switch to front camera';
  }
  function stopScanner() {
    var sc = scanner;
    scanner = null;
    if (sc) {
      try {
        var done = sc.stop();
        if (done && done.then) { done.catch(function () {}).then(function () { try { sc.clear(); } catch (e) {} }); }
        else { try { sc.clear(); } catch (e) {} }
      } catch (e) { try { sc.clear(); } catch (e2) {} }
    }
    $('scannerBox').classList.add('hidden');
  }
  function startScanner() {
    if (!window.Html5Qrcode) { toast('Scanner not available in this build. Type the 4-digit code instead.'); return; }
    $('scannerBox').classList.remove('hidden');
    updateCameraBtn();
    if (scanner) { return; }
    scanner = new window.Html5Qrcode('reader');
    var facing = cameraFacing; // 'user' = front (default), 'environment' = rear
    scanner.start({ facingMode: facing }, { fps: 10, qrbox: 250 },
      function (decoded) {
        if (confirmOpen) return; // a name/price confirm is already on screen
        stopScanner();
        showScannedProduct(decoded);
      },
      function () { /* scanning frame errors are normal */ }
    ).catch(function (err) {
      scanner = null;
      scannerBlocked = true;
      $('scannerBox').classList.add('hidden');
      toast('Camera could not start (' + (err && err.message ? err.message : err) + '). Type the 4-digit code instead.');
    });
  }
  // v1.2 auto-scan: coming to the Bill screen starts the front camera
  // automatically (unless the cashier tapped Stop or permission was
  // denied). The camera then detects QR codes by itself, with no tap
  // needed per item.
  function maybeAutoStartScanner() {
    if (currentView !== 'bill') return;
    if (scannerBlocked) return;
    if (!window.Html5Qrcode) return;
    startScanner();
  }
  function switchCameraFacing() {
    cameraFacing = cameraFacing === 'user' ? 'environment' : 'user';
    updateCameraBtn();
    var wasOpen = !$('scannerBox').classList.contains('hidden');
    stopScanner();
    if (wasOpen) startScanner();
    toast(cameraFacing === 'user' ? 'Front camera selected' : 'Rear camera selected');
  }
  function showScannedProduct(rawCode) {
    var code = String(rawCode || '').trim();
    var m = code.match(/\d{4}/);
    if (m && code.length > 4) code = m[0];
    if (!L.isValidCode(code)) { toast('Scanned code is not a 4-digit Shopkit code: ' + rawCode); return; }
    var product = L.findProduct(state, code);
    if (!product) {
      showModal('<h2>Unknown QR code ' + esc(code) + '</h2>' +
        '<p class="muted">This code is not in products yet. Only the owner (with PIN) can add it.</p>' +
        '<button id="unknownAddBtn" class="btn primary big full">Owner: Add Product ' + esc(code) + '</button>' +
        '<button id="unknownCancelBtn" class="btn full">Cancel</button>');
      $('unknownCancelBtn').onclick = function () { closeModal(); startScanner(); };
      $('unknownAddBtn').onclick = function () {
        closeModal();
        requireOwner('Add new product', function () { openProductForm(null, code); });
      };
      return;
    }
    showProductConfirm(product, { allowScanAgain: true });
  }
  // LARGE confirmation (Vikash requirement): product name + price must be
  // clearly visible BEFORE anything joins the bill. Used after a QR scan
  // and after tapping a name-search result on the Bill screen (v1.1).
  function showProductConfirm(product, opts) {
    opts = opts || {};
    showModal('<div class="scanned-card">' +
      '<div class="muted scanned-label">' + esc(opts.fromSearch ? 'Product found — check the price' : 'Scanned product') + '</div>' +
      '<div class="scanned-name">' + esc(product.name) + '</div>' +
      '<div class="scanned-price">' + money(product.price) + '</div>' +
      '<div class="muted">Code <span class="chip">' + esc(product.code) + '</span> · Stock ' + product.stock + '</div>' +
      '</div>' +
      '<button id="scanAddBtn" class="btn success big full">Add to Bill</button>' +
      (opts.allowScanAgain ? '<button id="scanAgainBtn" class="btn full">Scan Again</button>' : '') +
      '<button id="scanCancelBtn" class="btn full">Cancel</button>');
    $('scanCancelBtn').onclick = function () { closeModal(); if (opts.allowScanAgain) startScanner(); };
    if (opts.allowScanAgain) $('scanAgainBtn').onclick = function () { closeModal(); startScanner(); };
    $('scanAddBtn').onclick = function () {
      L.cartAdd(cart, product.code);
      lastAdded = product.code;
      $('lastSalePanel').classList.add('hidden');
      closeModal();
      if (opts.clearSearch) {
        var si = $('productSearch'); if (si) si.value = '';
        var sb = $('searchResults'); if (sb) sb.innerHTML = '';
      }
      renderCart();
      toast(product.name + ' added to bill');
      if (opts.allowScanAgain) startScanner();
    };
  }
  // After a NEW product is saved (v1.1): show its auto code big and offer
  // the label download right away, so the label is never missed.
  function showSavedProduct(product) {
    showModal('<div class="scanned-card">' +
      '<div class="muted scanned-label">Product saved — stick this label on it</div>' +
      '<div class="scanned-name">' + esc(product.name) + '</div>' +
      '<div class="auto-code">' + esc(product.code) + '</div>' +
      '<div class="muted">' + money(product.price) + ' · Stock ' + product.stock + '</div>' +
      '</div>' +
      '<p class="muted small">Scanning this label later will show the name and price big on screen before adding to a bill.</p>' +
      '<button id="savedLabelBtn" class="btn primary big full">Download Label PDF</button>' +
      '<button id="savedDoneBtn" class="btn full">Done</button>');
    $('savedDoneBtn').onclick = closeModal;
    $('savedLabelBtn').onclick = function () { generateLabelsPDF([product]); };
  }

  // ---------- Products ----------
  function isLow(p) { return state.settings.lowStockAlerts && p.minStock != null && p.stock < p.minStock; }
  function renderProducts() {
    var q = ($('prodSearch').value || '').toLowerCase();
    var list = state.products.filter(function (p) {
      return !q || p.name.toLowerCase().indexOf(q) >= 0 || p.code.indexOf(q) >= 0;
    });
    var box = $('productList');
    if (!list.length) {
      box.innerHTML = '<div class="card"><p class="muted">No products yet. Owner: tap “+ Add Product”, enter name, price, cost price and stock. Then print its QR label from Labels.</p></div>';
      return;
    }
    box.innerHTML = list.map(function (p) {
      return '<div class="product-item">' +
        '<div class="item-top"><span>' + esc(p.name) + '</span><span>' + money(p.price) + '</span></div>' +
        '<div class="muted small">Code <span class="chip">' + esc(p.code) + '</span> · Stock ' + p.stock +
        (p.minStock != null ? ' · Min ' + p.minStock : '') +
        (ownerUnlocked ? ' · Cost ' + money(p.costPrice) : '') +
        (isLow(p) ? ' · <span class="chip low-badge">Low stock</span>' : '') + '</div>' +
        '<div class="qty-row">' +
        '<button class="btn small primary" data-act="add" data-code="' + esc(p.code) + '">Add to Bill</button>' +
        '<button class="btn small" data-act="edit" data-code="' + esc(p.code) + '">Edit / Price</button>' +
        '<button class="btn small" data-act="label" data-code="' + esc(p.code) + '">Label</button>' +
        '</div></div>';
    }).join('');
    box.querySelectorAll('button[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-code'), act = btn.getAttribute('data-act');
        if (act === 'add') { addByCode(code); showView('bill'); }
        if (act === 'edit') requireOwner('Edit product / change price', function () { openProductForm(code); });
        if (act === 'label') {
          var p = L.findProduct(state, code);
          if (p) generateLabelsPDF([p]);
        }
      });
    });
  }
  function openProductForm(editCode, presetCode) {
    var p = editCode ? L.findProduct(state, editCode) : null;
    // v1.1: the 4-digit code is AUTO-created. The owner never types or
    // generates it. New product: a fresh unique code is shown read-only
    // (or the scanned unknown code, if the cashier scanned a new label).
    // Edit: the code is fixed for that product and shown read-only.
    var shownCode = p ? p.code : (presetCode || L.generateUniqueCode(state));
    var codeLabel = p ? '4-digit QR code (fixed for this product)'
      : (presetCode ? '4-digit QR code (from the scan)' : '4-digit QR code — auto-created for you');
    showModal('<h2>' + (p ? 'Edit Product' : 'Add Product') + '</h2>' +
      '<label>' + esc(codeLabel) + '</label>' +
      '<div class="auto-code" id="pfCodeShown">' + esc(shownCode) + '</div>' +
      (p ? '' : '<p class="muted small">You do not need to type or generate this number. Fill name and price, save, then download the label.</p>') +
      '<label>Product name<input id="pfName" type="text" value="' + esc(p ? p.name : '') + '"></label>' +
      '<label>Price (₹)<input id="pfPrice" type="number" inputmode="decimal" step="0.01" min="0" value="' + (p ? p.price : '') + '"></label>' +
      '<label>Cost price (₹)<input id="pfCost" type="number" inputmode="decimal" step="0.01" min="0" value="' + (p ? p.costPrice : '') + '"></label>' +
      '<label>Stock<input id="pfStock" type="number" inputmode="numeric" step="1" min="0" value="' + (p ? p.stock : 0) + '"></label>' +
      '<label>Minimum stock for alert (optional)<input id="pfMin" type="number" inputmode="numeric" step="1" min="0" value="' + (p && p.minStock != null ? p.minStock : '') + '"></label>' +
      '<p id="pfMsg" class="warn"></p>' +
      '<button id="pfSave" class="btn primary big full">' + (p ? 'Save Changes' : 'Save Product') + '</button>' +
      (p ? '<button id="pfDelete" class="btn danger full">Delete Product</button>' : '') +
      '<button id="pfCancel" class="btn full">Cancel</button>');
    $('pfCancel').onclick = closeModal;
    if (p) {
      $('pfDelete').onclick = function () {
        if (confirm('Delete product ' + p.name + '? Past bills keep their saved copy.')) {
          L.deleteProduct(state, p.code);
          save(); closeModal(); renderProducts(); renderLabels(); renderHeader();
          toast('Product deleted');
        }
      };
    }
    $('pfSave').onclick = function () {
      try {
        var data = {
          name: $('pfName').value,
          price: $('pfPrice').value, costPrice: $('pfCost').value,
          stock: $('pfStock').value, minStock: $('pfMin').value
        };
        var saved = null;
        if (p) L.updateProduct(state, p.code, data);
        else { data.code = shownCode; saved = L.addProduct(state, data); }
        save(); closeModal(); renderProducts(); renderLabels(); renderHeader();
        if (saved) showSavedProduct(saved);
        else toast('Product updated');
      } catch (e) { $('pfMsg').textContent = e.message; }
    };
  }

  // ---------- Labels PDF ----------
  function qrImageDataUrl(code) {
    if (!window.qrcode) throw new Error('QR library not loaded in this build');
    var qr = window.qrcode(0, 'M');
    qr.addData(code);
    qr.make();
    var html = qr.createImgTag(4, 8);
    var m = String(html).match(/src="([^"]+)"/);
    if (!m) throw new Error('QR image could not be created');
    return m[1];
  }
  function generateLabelsPDF(products) {
    if (!products.length) { toast('No products to label'); return; }
    if (!window.jspdf) { toast('PDF library not loaded in this build. Reinstall the APK built with bundled libraries.'); return; }
    try {
      var JsPDF = window.jspdf.jsPDF;
      var doc = new JsPDF({ unit: 'mm', format: 'a4' });
      var perRow = 3, labelW = 62, labelH = 42, x0 = 8, y0 = 10;
      products.forEach(function (p, idx) {
        var col = idx % perRow, row = Math.floor(idx / perRow);
        var perPage = 18;
        if (idx > 0 && idx % perPage === 0) { doc.addPage(); row = 0; }
        var x = x0 + col * (labelW + 4), y = y0 + row * (labelH + 4);
        doc.setDrawColor(180); doc.rect(x, y, labelW, labelH);
        doc.addImage(qrImageDataUrl(p.code), 'PNG', x + 4, y + 3, 28, 28);
        doc.setFontSize(11); doc.setFont('helvetica', 'bold');
        doc.text(String(p.name).slice(0, 22), x + 35, y + 12, { maxWidth: labelW - 38 });
        doc.setFontSize(13); doc.text(money(p.price), x + 35, y + 22);
        doc.setFontSize(10); doc.setFont('helvetica', 'normal');
        doc.text('Code: ' + p.code, x + 35, y + 30);
        doc.setFontSize(8); doc.text(state.settings.shopName || 'Shopkit', x + 4, y + labelH - 3);
      });
      var blob = doc.output('blob');
      var fname = products.length === 1
        ? ('shopkit-label-' + products[0].code + '-' + String(products[0].name).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 30) + '.pdf')
        : 'shopkit-labels.pdf';
      if (!blob || blob.size === 0) throw new Error('PDF file is empty');
      shareOrDownload(fname, blob, 'application/pdf');
    } catch (e) { toast('Label PDF failed: ' + e.message); }
  }
  function renderLabels() {
    var box = $('labelList');
    if (!state.products.length) {
      box.innerHTML = '<div class="card"><p class="muted">No products yet. Add a product first, then its label will appear here.</p></div>';
      return;
    }
    box.innerHTML = state.products.map(function (p) {
      return '<div class="product-item"><div class="item-top"><span>' + esc(p.name) + '</span><span>' + money(p.price) + '</span></div>' +
        '<div class="muted small">Code <span class="chip">' + esc(p.code) + '</span></div>' +
        '<div class="qty-row"><button class="btn small" data-code="' + esc(p.code) + '">Download Label PDF</button></div></div>';
    }).join('');
    box.querySelectorAll('button[data-code]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = L.findProduct(state, btn.getAttribute('data-code'));
        if (p) generateLabelsPDF([p]);
      });
    });
  }

  // ---------- Share helpers ----------
  // v1.1 download fix: inside the Android WebView a plain <a download>
  // often does nothing (this was the "label will not download" issue).
  // On the phone we write the file with Capacitor Filesystem, then open
  // the phone's Save/Share sheet (Save to Downloads, WhatsApp, Print...).
  // In a desktop browser we fall back to share / anchor download.
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () {
        var str = String(r.result || '');
        var i = str.indexOf(',');
        resolve(i >= 0 ? str.slice(i + 1) : str);
      };
      r.onerror = function () { reject(r.error || new Error('Could not read the file')); };
      r.readAsDataURL(blob);
    });
  }
  function saveFileNative(filename, blob) {
    var Cap = window.Capacitor || null;
    var FS = window.CapacitorFilesystem || (Cap && Cap.Plugins && Cap.Plugins.Filesystem) || null;
    var sharePlugin = window.CapacitorShare || (Cap && Cap.Plugins && Cap.Plugins.Share) || null;
    var dir = (window.CapacitorDirectory && window.CapacitorDirectory.DOCUMENTS) || 'DOCUMENTS';
    var isNative = !!(Cap && typeof Cap.isNativePlatform === 'function' && Cap.isNativePlatform());
    if (!isNative || !FS) return Promise.resolve(false);
    return blobToBase64(blob).then(function (b64) {
      return FS.writeFile({ path: filename, data: b64, directory: dir });
    }).then(function (written) {
      var uri = written && written.uri;
      if (sharePlugin && uri) {
        return sharePlugin.share({ title: filename, url: uri, dialogTitle: 'Save or share file' }).then(function () {
          toast(filename + ' — use Save/Share in the phone menu');
        }).catch(function () {
          toast(filename + ' saved in the app files. Tap Download again if you still need it.');
        });
      }
      toast('File saved: ' + filename);
      return null;
    }).then(function () { return true; });
  }
  function shareOrDownload(filename, blob, type) {
    saveFileNative(filename, blob).then(function (done) {
      if (done) return;
      var file = null;
      try { file = new File([blob], filename, { type: type }); } catch (e) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: filename }).catch(function () { downloadBlob(filename, blob); });
        return;
      }
      downloadBlob(filename, blob);
    }).catch(function (e) {
      toast('Phone save failed: ' + (e && e.message ? e.message : e) + ' — trying download');
      downloadBlob(filename, blob);
    });
  }
  function downloadBlob(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function whatsappShare(text) {
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }

  // ---------- Credit list (cashier may view) ----------
  function renderCreditList(container) {
    if (!container) return;
    var balances = L.creditBalances(state);
    if (!balances.length) { container.innerHTML = '<p class="muted">No credit pending 🟢</p>'; return; }
    container.innerHTML = balances.map(function (b) {
      return '<div class="credit-item"><div class="item-top"><span>' + esc(b.customer) + '</span><span>' + money(b.total) + '</span></div>' +
        '<div class="muted small">' + b.bills + ' credit bill(s)</div>' +
        '<div class="qty-row"><button class="btn small whatsapp" data-customer="' + esc(b.customer) + '" data-total="' + b.total + '">WhatsApp Reminder</button></div></div>';
    }).join('');
    container.querySelectorAll('button[data-customer]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        whatsappShare(L.creditReminderText(btn.getAttribute('data-customer'), parseFloat(btn.getAttribute('data-total')), state.settings.shopName));
      });
    });
  }

  // ---------- Reports ----------
  function renderReports() {
    var r = L.reports(state, reportRange, Date.now());
    $('reportSummary').innerHTML =
      '<div class="stat-grid">' +
      '<div class="stat"><div class="muted small">Gross total (before discount)</div><div class="v">' + money(r.grossTotal) + '</div></div>' +
      '<div class="stat"><div class="muted small">Total discount given</div><div class="v">-' + money(r.discountTotal) + '</div></div>' +
      '<div class="stat"><div class="muted small">Net total received</div><div class="v">' + money(r.netTotal != null ? r.netTotal : r.totalSales) + '</div></div>' +
      '<div class="stat"><div class="muted small">Profit after discount</div><div class="v">' + money(r.profit) + '</div></div>' +
      '<div class="stat"><div class="muted small">Number of bills</div><div class="v">' + r.count + '</div></div>' +
      '<div class="stat"><div class="muted small">Cash total</div><div class="v">' + money(r.byPayment.cash) + '</div></div>' +
      '<div class="stat"><div class="muted small">UPI total</div><div class="v">' + money(r.byPayment.upi) + '</div></div>' +
      '<div class="stat"><div class="muted small">Credit total</div><div class="v">' + money(r.byPayment.credit) + '</div></div>' +
      '</div>';
    function listRows(arr, suffix, fmt) {
      if (!arr.length) return '<p class="muted">No sales in this range yet.</p>';
      return arr.map(function (x) {
        return '<div class="search-hit"><span>' + esc(x.name) + ' <span class="chip">' + esc(x.code) + '</span></span><strong>' + fmt(x.value) + suffix + '</strong></div>';
      }).join('');
    }
    $('bestSellers').innerHTML = '<div class="muted small">By quantity</div>' + listRows(r.bestByQty, '', function (v) { return v; }) +
      '<div class="muted small">By amount</div>' + listRows(r.bestByAmount, '', function (v) { return money(v); }) +
      (r.profitByItem.length ? '<div class="muted small">Profit by item</div>' + listRows(r.profitByItem.slice(0, 5), '', function (v) { return money(v); }) : '');
    var maxBills = Math.max.apply(null, r.peakHours.map(function (h) { return h.bills; }).concat([1]));
    $('peakBars').innerHTML = r.peakHours.map(function (h) {
      var pct = Math.round((h.bills / maxBills) * 100);
      return '<div class="peak-col" title="' + h.hour + ':00 - ' + h.bills + ' bills, ' + money(h.amount) + '"><div class="peak-bar" style="height:' + pct + '%"></div><div class="peak-lab">' + h.hour + '</div></div>';
    }).join('');
    $('lowStockReport').innerHTML = r.lowStock.length
      ? r.lowStock.map(function (p) { return '<div class="search-hit"><span>' + esc(p.name) + ' <span class="chip">' + esc(p.code) + '</span></span><strong>Stock ' + p.stock + ' / min ' + p.minStock + '</strong></div>'; }).join('')
      : '<p class="muted">No low stock (items below their minimum).</p>';
    renderCreditList($('creditListReport'));
    var salesDesc = r.sales.slice().sort(function (a, b) { return b.billNo - a.billNo; });
    $('salesList').innerHTML = salesDesc.length ? salesDesc.map(function (s) {
      var d = new Date(s.ts);
      return '<div class="sale-item"><div class="item-top"><span>Bill #' + s.billNo + ' · ' + money(L.salePayable(s)) + '</span><span class="chip">' + esc(s.payment.toUpperCase()) + '</span></div>' +
        '<div class="muted small">' + d.toLocaleString('en-IN') + (s.customer ? ' · ' + esc(s.customer) : '') + (s.discount > 0 ? ' · Gross ' + money(L.saleGross(s)) + ' · Discount -' + money(s.discount) + ' · Payable ' + money(L.salePayable(s)) : '') + '</div>' +
        '<div class="small">' + s.items.map(function (it) { return esc(it.name) + ' x' + it.qty; }).join(', ') + '</div>' +
        '<div class="qty-row"><button class="btn small" data-act="edit" data-bill="' + s.billNo + '">Edit Sale</button>' +
        '<button class="btn small danger" data-act="delete" data-bill="' + s.billNo + '">Delete Sale</button></div></div>';
    }).join('') : '<p class="muted">No sales in this range yet.</p>';
    $('salesList').querySelectorAll('button[data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var billNo = Number(btn.getAttribute('data-bill'));
        if (btn.getAttribute('data-act') === 'delete') confirmDeleteSale(billNo);
        else openEditSale(billNo);
      });
    });
  }
  function confirmDeleteSale(billNo) {
    var sale = L.findSale(state, billNo);
    showModal('<h2>Delete Bill #' + billNo + '?</h2>' +
      '<p class="muted">Total ' + money(sale.total) + ' (' + esc(sale.payment.toUpperCase()) + '). Stock will be added back. This cannot be undone here.</p>' +
      '<button id="delSaleYes" class="btn danger big full">Yes, Delete Sale</button>' +
      '<button id="delSaleNo" class="btn full">Cancel</button>');
    $('delSaleNo').onclick = closeModal;
    $('delSaleYes').onclick = function () {
      try { L.deleteSale(state, billNo); save(); closeModal(); renderReports(); renderHeader(); toast('Bill #' + billNo + ' deleted, stock restored'); }
      catch (e) { toast(e.message); }
    };
  }
  function openEditSale(billNo) {
    var sale = L.findSale(state, billNo);
    var rows = sale.items.map(function (it, i) {
      return '<label>' + esc(it.name) + ' (' + esc(it.code) + ') — qty<input type="number" min="0" step="1" id="esQty' + i + '" value="' + it.qty + '"></label>';
    }).join('');
    showModal('<h2>Edit Bill #' + billNo + '</h2>' + rows +
      '<label>Payment<select id="esPayment" style="width:100%;min-height:52px;font-size:18px;">' +
      ['cash', 'upi', 'credit'].map(function (p) { return '<option value="' + p + '"' + (sale.payment === p ? ' selected' : '') + '>' + p.toUpperCase() + '</option>'; }).join('') +
      '</select></label>' +
      '<label>Customer (for credit)<input id="esCustomer" type="text" value="' + esc(sale.customer || '') + '"></label>' +
      '<label>Discount (₹, optional)<input id="esDiscount" type="number" inputmode="decimal" step="0.01" min="0" value="' + (sale.discount || 0) + '"></label>' +
      '<p id="esMsg" class="warn"></p>' +
      '<button id="esSave" class="btn primary big full">Save Edited Sale</button>' +
      '<button id="esCancel" class="btn full">Cancel</button>');
    $('esCancel').onclick = closeModal;
    $('esSave').onclick = function () {
      try {
        var items = sale.items.map(function (it, i) { return { code: it.code, qty: Math.floor(Number($('esQty' + i).value || 0)) }; }).filter(function (x) { return x.qty > 0; });
        L.editSale(state, billNo, {
          items: items, payment: $('esPayment').value,
          customer: $('esCustomer').value, discount: $('esDiscount').value
        });
        save(); closeModal(); renderReports(); renderHeader();
        toast('Bill #' + billNo + ' updated, stock adjusted');
      } catch (e) { $('esMsg').textContent = e.message; }
    };
  }

  // ---------- Settings ----------
  function renderSettings() {
    $('shopNameInput').value = state.settings.shopName || 'Shopkit';
    $('lowStockToggle').checked = !!state.settings.lowStockAlerts;
    $('productCount').textContent = state.products.length;
    updateOwnerUI();
  }

  // ---------- Events ----------
  function bindEvents() {
    $('setupBtn').addEventListener('click', function () {
      var p1 = $('setupPin').value, p2 = $('setupPin2').value;
      if (!L.isValidPinFormat(p1)) { toast('PIN must be 4 to 6 digits'); return; }
      if (p1 !== p2) { toast('PINs do not match'); return; }
      state = L.newState(p1, Date.now());
      cart = [];
      save();
      $('setupView').classList.add('hidden');
      $('appView').classList.remove('hidden');
      renderHeader(); renderCart(); renderCreditList($('creditListBill'));
      maybeAutoStartScanner();
      toast('Shopkit ready. Owner: add products, then print labels.');
    });

    $('scanBtn').addEventListener('click', function () { scannerBlocked = false; startScanner(); });
    $('stopScanBtn').addEventListener('click', function () { scannerBlocked = true; stopScanner(); });
    $('switchCameraBtn').addEventListener('click', switchCameraFacing);
    $('manualAddBtn').addEventListener('click', function () { addByCode($('manualCode').value); $('manualCode').value = ''; });
    $('manualCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') { addByCode($('manualCode').value); $('manualCode').value = ''; } });
    $('undoBtn').addEventListener('click', function () {
      if (lastAdded) { L.cartUndoLast(cart, lastAdded); renderCart(); }
    });
    $('productSearch').addEventListener('input', function () {
      var q = this.value;
      var box = $('searchResults');
      if (!q.trim()) { box.innerHTML = ''; return; }
      var hits = L.searchProducts(state, q, 8);
      box.innerHTML = hits.length ? hits.map(function (p) {
        return '<button type="button" class="search-hit search-hit-btn" data-code="' + esc(p.code) + '">' +
          '<span>' + esc(p.name) + ' <span class="chip">' + esc(p.code) + '</span> · ' + money(p.price) + '<br><span class="muted small">Stock ' + p.stock + '</span></span>' +
          '<strong>Add ›</strong></button>';
      }).join('') : '<p class="muted">No match for “' + esc(q.trim()) + '”. Scan the QR label, or owner: add this product in Products.</p>';
      box.querySelectorAll('button[data-code]').forEach(function (b) {
        b.addEventListener('click', function () {
          var prod = L.findProduct(state, b.getAttribute('data-code'));
          if (prod) showProductConfirm(prod, { fromSearch: true, clearSearch: true });
        });
      });
    });

    $('paymentTabs').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        currentPayment = b.getAttribute('data-pay');
        $('paymentTabs').querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
        $('creditPanel').classList.toggle('hidden', currentPayment !== 'credit');
      });
    });
    $('discountAmount').addEventListener('input', updateBillTotals);

    $('saveBillBtn').addEventListener('click', function () {
      try {
        var result = L.checkout(state, cart, {
          payment: currentPayment,
          customer: $('customerName').value,
          discount: $('discountAmount').value,
          now: Date.now()
        });
        lastSale = result.sale;
        cart = []; lastAdded = null;
        $('discountAmount').value = ''; $('customerName').value = '';
        save();
        $('lastSaleTitle').textContent = 'Bill #' + lastSale.billNo + ' saved · Payable ' + money(L.salePayable(lastSale)) + (lastSale.discount > 0 ? ' (Total ' + money(L.saleGross(lastSale)) + ' − Discount ' + money(lastSale.discount) + ')' : '');
        $('lastSaleText').textContent = L.receiptText(lastSale, state.settings.shopName);
        $('lastSalePanel').classList.remove('hidden');
        renderCart(); renderHeader(); renderCreditList($('creditListBill'));
        if (result.warnings.length) toast('Saved with stock warning: ' + result.warnings.join('; '));
        else toast('Bill #' + lastSale.billNo + ' saved');
        window.scrollTo(0, 0);
      } catch (e) { toast(e.message); }
    });
    $('whatsappReceiptBtn').addEventListener('click', function () {
      if (lastSale) whatsappShare(L.receiptText(lastSale, state.settings.shopName));
    });
    $('newBillBtn').addEventListener('click', function () {
      $('lastSalePanel').classList.add('hidden');
      lastSale = null;
      renderCart();
    });

    $('addProductBtn').addEventListener('click', function () {
      requireOwner('Add product', function () { openProductForm(null); });
    });
    $('prodSearch').addEventListener('input', renderProducts);

    $('allLabelsBtn').addEventListener('click', function () { generateLabelsPDF(state.products.slice()); });

    $('reportsUnlockBtn').addEventListener('click', function () {
      if (tryUnlock($('reportsPin').value, $('reportsLockMsg'))) {
        $('reportsPin').value = '';
        renderReports();
        toast('Owner reports unlocked');
      }
    });
    $('lockOwnerBtn').addEventListener('click', function () {
      ownerUnlocked = false; updateOwnerUI(); renderProducts(); toast('Owner section locked');
    });
    $('rangeTabs').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        reportRange = b.getAttribute('data-range');
        $('rangeTabs').querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
        renderReports();
      });
    });
    $('exportSalesBtn').addEventListener('click', function () {
      requireOwner('Export CSV', function () {
        var r = L.reports(state, reportRange, Date.now());
        shareOrDownload('shopkit-sales-' + reportRange + '.csv', new Blob([L.salesCsv(r.sales)], { type: 'text/csv' }), 'text/csv');
      });
    });
    $('exportProductsBtn').addEventListener('click', function () {
      requireOwner('Export CSV', function () {
        shareOrDownload('shopkit-products.csv', new Blob([L.productsCsv(state.products)], { type: 'text/csv' }), 'text/csv');
      });
    });

    $('saveShopBtn').addEventListener('click', function () {
      state.settings.shopName = $('shopNameInput').value.trim() || 'Shopkit';
      save(); renderHeader(); toast('Shop name saved');
    });
    $('lowStockToggle').addEventListener('change', function () {
      state.settings.lowStockAlerts = this.checked;
      save(); toast(this.checked ? 'Low-stock alerts ON' : 'Low-stock alerts OFF');
    });
    $('settingsUnlockBtn').addEventListener('click', function () {
      if (ownerUnlocked) { ownerUnlocked = false; updateOwnerUI(); renderSettings(); toast('Owner section locked'); return; }
      requireOwner('Unlock owner section', function () { renderSettings(); });
    });
    $('changePinBtn').addEventListener('click', function () {
      var r = L.changePin(state, $('currentPin').value, $('newPin').value, Date.now());
      save();
      if (r.ok) {
        $('currentPin').value = ''; $('newPin').value = '';
        ownerUnlocked = true; updateOwnerUI();
        toast('PIN changed');
      } else if (r.locked) {
        toast('Wrong current PIN. Owner locked for ' + Math.ceil((r.retryAfterSec || 300) / 60) + ' minutes.');
        updateOwnerUI();
      } else {
        toast('Wrong current PIN. ' + (r.attemptsLeft != null ? r.attemptsLeft + ' attempts left.' : ''));
      }
    });
  }

  // ---------- Boot ----------
  document.addEventListener('DOMContentLoaded', function () {
    bindEvents();
    state = load();
    if (!state) {
      $('setupView').classList.remove('hidden');
      return;
    }
    $('setupView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    renderHeader(); renderCart(); renderCreditList($('creditListBill'));
    maybeAutoStartScanner();
  });
})();
