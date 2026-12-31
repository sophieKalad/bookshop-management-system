let currentUser = null;
let selectedCategory = '';
let booksCache = [];
let adminBooksCache = [];
let publishersCache = [];

function escapeHtml(val) {
  return String(val === null || val === undefined ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer;
function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  clearTimeout(toastTimer);
  el.textContent = msg;
  el.className = 'toast ' + (isErr ? 'err' : 'ok');
  el.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
  // Errors stay visible until dismissed or replaced; success messages time out.
  if (!isErr) toastTimer = setTimeout(() => { el.className = 'toast'; }, 4500);
}
document.getElementById('toast').addEventListener('click', () => {
  document.getElementById('toast').className = 'toast';
});
document.addEventListener('input', e => e.target.removeAttribute('aria-invalid'));
document.addEventListener('change', e => e.target.removeAttribute('aria-invalid'));

function validationFieldId(path, method, field) {
  const profile = { first_name:'pFirst', last_name:'pLast', email:'pEmail', phone:'pPhone', shipping_address:'pAddress' };
  const maps = {
    '/api/login': {username:'loginUser',password:'loginPass'},
    '/api/signup': {username:'regUser',password:'regPass',first_name:'regFirst',last_name:'regLast',email:'regEmail',phone:'regPhone',shipping_address:'regAddress'},
    '/api/profile': profile,
    '/api/profile/password': {newPassword:'newPass',confirmPassword:'confirmPass'},
    '/api/admin/publishers': {name:'pubName',address:'pubAddress',phone:'pubPhone'},
    '/api/checkout': {cardNumber:'ccNumber',expiryDate:'ccExpiry'},
    '/api/admin/reports/sales-period': {startDate:'rStartDate',endDate:'rEndDate'},
    '/api/admin/reports/top-books': {category:'rCategory'},
    '/api/admin/reports/book-orders-count': {isbn:'rIsbn'}
  };
  if (path.startsWith('/api/admin/books')) {
    const prefix = method === 'POST' ? 'a' : 'e';
    const suffix = {isbn:'Isbn',title:'Title',publisher_id:'Publisher',publication_year:'Year',price:'Price',category:'Category',quantity_in_stock:'Stock',threshold:'Threshold',authors:'Authors'}[field];
    return suffix && prefix + suffix;
  }
  if (path === '/api/books') {
    const admin = !document.getElementById('view-admin').classList.contains('hidden');
    return admin ? {field:'adminSearchField',query:'adminSearchQuery',category:'adminSearchCategory'}[field] : {field:'searchField',query:'searchQuery'}[field];
  }
  return maps[path]?.[field];
}
function markInvalid(path,method,field) {
  const el=document.getElementById(validationFieldId(path,method,field));
  if (el && el.getClientRects().length) {
    el.setAttribute('aria-invalid','true');
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'nearest'});
  }
}
async function api(url, opts = {}) {
  const parsed = new URL(url, location.origin);
  const method = opts.method || 'GET';
  const body = opts.body ? JSON.parse(opts.body) : {};
  const issue = BookshopValidation.validate(method,parsed.pathname,body,Object.fromEntries(parsed.searchParams));
  if (issue) {
    markInvalid(parsed.pathname,method,issue.field);
    throw new Error(issue.error);
  }
  let res;
  try { res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts }); }
  catch { throw new Error('Cannot connect to the server. Check that Node.js and MySQL are running.'); }
  let data;
  try { data = await res.json(); }
  catch { throw new Error('The server returned an unexpected response. Please try again.'); }
  if (!res.ok) {
    markInvalid(parsed.pathname,method,data.field);
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function goHome() {
  if (!currentUser) showView('login');
  else showView(currentUser.role === 'Admin' ? 'admin' : 'home');
}

function showView(view) {
  document.querySelectorAll('[aria-invalid=true]').forEach(el=>el.removeAttribute('aria-invalid'));
  ['login', 'register', 'home', 'cart', 'orders', 'profile', 'admin'].forEach((v) => {
    document.getElementById('view-' + v).classList.add('hidden');
  });
  document.getElementById('view-' + view).classList.remove('hidden');
  if (view === 'home') searchBooks();
  if (view === 'cart') {
    document.getElementById('checkoutSuccess').classList.add('hidden');
    document.getElementById('checkoutCard').classList.remove('hidden');
    loadCart();
  }
  if (view === 'orders') loadOrders();
  if (view === 'admin') {
    loadPublishers();
    loadAdminBooks();
    loadPublisherOrders();
  }
}

function showAdminTab(tab, btn) {
  document.querySelectorAll('.admin-panel').forEach((p) => p.classList.add('hidden'));
  document.querySelectorAll('.admin-tab').forEach((b) => b.classList.remove('active'));
  document.getElementById('admin-' + tab).classList.remove('hidden');
  if (btn) btn.classList.add('active');
  if (tab === 'books') loadAdminBooks();
  if (tab === 'publishers') loadPublishers();
  if (tab === 'puborders') loadPublisherOrders();
}

function localDateString(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function setDefaultReportDates() {
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 90);
  document.getElementById('rStartDate').value = localDateString(start);
  document.getElementById('rEndDate').value = localDateString(today);
}

async function init() {
  setDefaultReportDates();
  try {
    const data = await api('/api/me');
    if (data.user) onAuthenticated(data.user);
    else showView('login');
  } catch { showView('login'); }
}

async function onAuthenticated(user) {
  currentUser = user;
  const isAdmin = user.role === 'Admin';
  document.getElementById('navLinks').classList.remove('hidden');
  document.getElementById('navAdminBtn').classList.toggle('hidden', !isAdmin);
  document.getElementById('navOrdersBtn').classList.toggle('hidden', isAdmin);
  document.getElementById('navCartBtn').classList.toggle('hidden', isAdmin);

  document.getElementById('pFirst').value = user.first_name || '';
  document.getElementById('pLast').value = user.last_name || '';
  document.getElementById('pEmail').value = user.email || '';
  document.getElementById('pPhone').value = user.phone || '';
  document.getElementById('pAddress').value = user.shipping_address || '';

  if (!isAdmin) await updateCartBadge();
  showView(isAdmin ? 'admin' : 'home');
}

async function login() {
  try {
    const data = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('loginUser').value,
        password: document.getElementById('loginPass').value
      })
    });
    toast(data.message);
    onAuthenticated(data.user);
  } catch (err) { toast(err.message, true); }
}

async function signup() {
  try {
    const data = await api('/api/signup', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('regUser').value,
        password: document.getElementById('regPass').value,
        first_name: document.getElementById('regFirst').value,
        last_name: document.getElementById('regLast').value,
        email: document.getElementById('regEmail').value,
        phone: document.getElementById('regPhone').value,
        shipping_address: document.getElementById('regAddress').value
      })
    });
    toast(data.message);
    onAuthenticated(data.user);
  } catch (err) { toast(err.message, true); }
}

async function logout() {
  try {
    const data = await api('/api/logout', { method: 'POST' });
    currentUser = null;
    document.getElementById('navLinks').classList.add('hidden');
    toast(data.message);
    showView('login');
  } catch (err) { toast(err.message, true); }
}

function filterCategory(cat, btn) {
  selectedCategory = cat;
  document.querySelectorAll('.pill').forEach((p) => p.classList.remove('active'));
  if (btn) btn.classList.add('active');
  searchBooks();
}

function resetSearch() {
  document.getElementById('searchField').value = 'title';
  document.getElementById('searchQuery').value = '';
  selectedCategory = '';
  document.querySelectorAll('.pill').forEach((p, idx) => p.classList.toggle('active', idx === 0));
  searchBooks();
}

async function searchBooks() {
  const params = new URLSearchParams({
    query: document.getElementById('searchQuery').value,
    field: document.getElementById('searchField').value,
    category: selectedCategory
  });
  try {
    booksCache = await api('/api/books?' + params.toString());
    const grid = document.getElementById('booksGrid');
    if (booksCache.length === 0) {
      grid.innerHTML = '<div class="card">No books matched your search criteria.</div>';
      return;
    }
    const isAdmin = currentUser && currentUser.role === 'Admin';
    grid.innerHTML = booksCache.map((b, idx) => `
      <div class="book-card">
        <div>
          <span class="badge ${b.quantity_in_stock > 0 ? 'badge-ok' : 'badge-err'}">${escapeHtml(b.availability)} (${Number(b.quantity_in_stock)})</span>
          <h3 style="margin-top:8px;">${escapeHtml(b.title)}</h3>
          <div class="book-meta"><b>ISBN:</b> ${escapeHtml(b.isbn)}</div>
          <div class="book-meta"><b>Author(s):</b> ${escapeHtml(b.authors || 'N/A')}</div>
          <div class="book-meta"><b>Publisher:</b> ${escapeHtml(b.publisher_name)} (${Number(b.publication_year)})</div>
          <div class="book-meta"><b>Category:</b> ${escapeHtml(b.category)}</div>
        </div>
        <div>
          <div class="book-price">$${Number(b.price).toFixed(2)}</div>
          ${isAdmin
            ? `<button class="btn btn-secondary" style="width:100%;" onclick="editFromCatalog(${idx})">EDIT IN ADMIN</button>`
            : `<button class="btn" style="width:100%;" onclick="addToCartByIdx(${idx})" ${b.quantity_in_stock <= 0 ? 'disabled' : ''}>ADD TO CART</button>`}
        </div>
      </div>
    `).join('');
  } catch (err) { toast(err.message, true); }
}

async function editFromCatalog(idx) {
  const b = booksCache[idx];
  if (!b) return;
  showView('admin');
  showAdminTab('books', document.querySelector('.admin-tab'));
  try {
    await loadPublishers();
    fillEditBookObj(b);
    document.getElementById('eIsbn').scrollIntoView({ block: 'center' });
  } catch (err) { toast(err.message, true); }
}

async function addToCartByIdx(idx) {
  const b = booksCache[idx];
  if (!b) return;
  try {
    const data = await api('/api/cart', { method: 'POST', body: JSON.stringify({ isbn: b.isbn, quantity: 1 }) });
    toast(data.message);
    updateCartBadge();
  } catch (err) { toast(err.message, true); }
}

async function updateCartBadge() {
  try {
    const data = await api('/api/cart');
    document.getElementById('cartBadge').textContent = data.count;
  } catch {}
}

async function loadCart() {
  try {
    const data = await api('/api/cart');
    const body = document.getElementById('cartBody');
    if (data.items.length === 0) {
      body.innerHTML = '<tr><td colspan="6">Your shopping cart is empty.</td></tr>';
    } else {
      body.innerHTML = data.items.map((i) => `
        <tr>
          <td>${escapeHtml(i.isbn)}</td><td>${escapeHtml(i.title)}</td><td>$${Number(i.unit_price).toFixed(2)}</td>
          <td>${Number(i.quantity)}</td><td>$${Number(i.subtotal).toFixed(2)}</td>
          <td><button class="btn btn-danger" data-isbn="${escapeHtml(i.isbn)}" onclick="removeFromCart(this.dataset.isbn)">REMOVE</button></td>
        </tr>
      `).join('');
    }
    const tot = Number(data.total).toFixed(2);
    document.getElementById('cartTotal').textContent = `Total: $${tot}`;
    document.getElementById('payBtn').textContent = `PAY $${tot}`;
    document.getElementById('cartBadge').textContent = data.count;
  } catch (err) { toast(err.message, true); }
}

async function removeFromCart(isbn) {
  try {
    await api('/api/cart/' + encodeURIComponent(isbn), { method: 'DELETE' });
    loadCart();
  } catch (err) { toast(err.message, true); }
}

async function checkout() {
  const btn = document.getElementById('payBtn');
  btn.disabled = true;
  try {
    const data = await api('/api/checkout', {
      method: 'POST',
      body: JSON.stringify({
        cardNumber: document.getElementById('ccNumber').value,
        expiryDate: document.getElementById('ccExpiry').value
      })
    });
    document.getElementById('ccNumber').value = '';
    document.getElementById('ccExpiry').value = '';
    document.getElementById('checkoutCard').classList.add('hidden');
    document.getElementById('checkoutSuccess').classList.remove('hidden');
    document.getElementById('checkoutSummary').innerHTML = `Order ID: <b>#${Number(data.order_id)}</b> | Total: <b>$${escapeHtml(data.total_price)}</b>`;
    loadCart();
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function loadOrders() {
  try {
    const rows = await api('/api/orders/history');
    const div = document.getElementById('ordersList');
    if (rows.length === 0) { div.innerHTML = '<p>No past orders found.</p>'; return; }
    div.innerHTML = `<table>
      <thead><tr><th>Order #</th><th>Date</th><th>ISBN</th><th>Book Title</th><th>Qty</th><th>Price</th><th>Order Total</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>#${Number(r.order_id)}</td><td>${escapeHtml(new Date(r.order_date).toLocaleString())}</td>
        <td>${escapeHtml(r.isbn)}</td><td>${escapeHtml(r.title)}</td><td>${Number(r.quantity)}</td>
        <td>$${Number(r.price_at_purchase).toFixed(2)}</td><td>$${Number(r.total_price).toFixed(2)}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  } catch (err) { toast(err.message, true); }
}

async function updateProfile() {
  try {
    const data = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({
        first_name: document.getElementById('pFirst').value,
        last_name: document.getElementById('pLast').value,
        email: document.getElementById('pEmail').value,
        phone: document.getElementById('pPhone').value,
        shipping_address: document.getElementById('pAddress').value
      })
    });
    currentUser = data.user;
    toast(data.message);
  } catch (err) { toast(err.message, true); }
}

async function updatePassword() {
  try {
    const data = await api('/api/profile/password', {
      method: 'PUT',
      body: JSON.stringify({
        newPassword: document.getElementById('newPass').value,
        confirmPassword: document.getElementById('confirmPass').value
      })
    });
    document.getElementById('newPass').value = '';
    document.getElementById('confirmPass').value = '';
    toast(data.message);
  } catch (err) { toast(err.message, true); }
}

// ---------------- ADMIN ----------------

async function loadPublishers() {
  try { publishersCache = await api('/api/publishers'); }
  catch (err) { toast(err.message, true); return; }
  const opts = publishersCache.map((p) => `<option value="${Number(p.id)}">${escapeHtml(p.name)}</option>`).join('');
  for (const id of ['aPublisher', 'ePublisher']) {
    const select = document.getElementById(id);
    const previous = select.value;
    select.innerHTML = opts;
    if (previous && publishersCache.some(p => String(p.id) === previous)) {
      select.value = previous;
    }
  }
  document.getElementById('publishersBody').innerHTML = publishersCache
    .map((p) => `<tr><td>${Number(p.id)}</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.address)}</td><td>${escapeHtml(p.phone)}</td></tr>`)
    .join('');
}

async function addPublisher() {
  try {
    const data = await api('/api/admin/publishers', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('pubName').value,
        address: document.getElementById('pubAddress').value,
        phone: document.getElementById('pubPhone').value
      })
    });
    toast(data.message);
    ['pubName', 'pubAddress', 'pubPhone'].forEach((id) => (document.getElementById(id).value = ''));
    loadPublishers();
  } catch (err) { toast(err.message, true); }
}

function resetAdminBookSearch() {
  document.getElementById('adminSearchField').value = 'all';
  document.getElementById('adminSearchQuery').value = '';
  document.getElementById('adminSearchCategory').value = '';
  loadAdminBooks();
}

async function loadAdminBooks() {
  const params = new URLSearchParams({
    field: document.getElementById('adminSearchField').value,
    query: document.getElementById('adminSearchQuery').value,
    category: document.getElementById('adminSearchCategory').value
  });
  try {
    adminBooksCache = await api('/api/books?' + params.toString());
    const tbody = document.getElementById('adminBooksBody');
    if (adminBooksCache.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10">No books matched your search.</td></tr>';
      return;
    }
    tbody.innerHTML = adminBooksCache.map((b, idx) => `
      <tr>
        <td>${escapeHtml(b.isbn)}</td><td>${escapeHtml(b.title)}</td><td>${escapeHtml(b.authors || '')}</td>
        <td>${escapeHtml(b.publisher_name)}</td><td>${escapeHtml(b.category)}</td>
        <td>${Number(b.publication_year)}</td><td>$${Number(b.price).toFixed(2)}</td><td>${Number(b.quantity_in_stock)}</td><td>${Number(b.threshold)}</td>
        <td><button class="btn btn-secondary" onclick="fillEditBookByIdx(${idx})">EDIT</button></td>
      </tr>
    `).join('');
  } catch (err) { toast(err.message, true); }
}

function fillEditBookByIdx(idx) {
  const b = adminBooksCache[idx];
  if (b) fillEditBookObj(b);
}

function fillEditBookObj(b) {
  document.querySelectorAll('#admin-books [aria-invalid=true]').forEach(el=>el.removeAttribute('aria-invalid'));
  document.getElementById('eIsbn').value = b.isbn;
  document.getElementById('eTitle').value = b.title;
  document.getElementById('ePublisher').value = b.publisher_id;
  document.getElementById('eYear').value = b.publication_year;
  document.getElementById('ePrice').value = b.price;
  document.getElementById('eCategory').value = b.category;
  document.getElementById('eStock').value = b.quantity_in_stock;
  document.getElementById('eThreshold').value = b.threshold;
  document.getElementById('eAuthors').value = b.authors || '';
}

async function addBook() {
  try {
    const data = await api('/api/admin/books', {
      method: 'POST',
      body: JSON.stringify({
        isbn: document.getElementById('aIsbn').value,
        title: document.getElementById('aTitle').value,
        publisher_id: document.getElementById('aPublisher').value,
        publication_year: document.getElementById('aYear').value,
        price: document.getElementById('aPrice').value,
        category: document.getElementById('aCategory').value,
        quantity_in_stock: document.getElementById('aStock').value,
        threshold: document.getElementById('aThreshold').value,
        authors: document.getElementById('aAuthors').value
      })
    });
    toast(data.message);
    loadAdminBooks();
  } catch (err) { toast(err.message, true); }
}

async function updateBook() {
  const isbn = document.getElementById('eIsbn').value;
  if (!isbn) { toast('Click EDIT on a book below first.', true); return; }
  try {
    const data = await api('/api/admin/books/' + encodeURIComponent(isbn), {
      method: 'PUT',
      body: JSON.stringify({
        title: document.getElementById('eTitle').value,
        publisher_id: document.getElementById('ePublisher').value,
        publication_year: document.getElementById('eYear').value,
        price: document.getElementById('ePrice').value,
        category: document.getElementById('eCategory').value,
        quantity_in_stock: document.getElementById('eStock').value,
        threshold: document.getElementById('eThreshold').value,
        authors: document.getElementById('eAuthors').value
      })
    });
    toast(data.message);
    loadAdminBooks();
    loadPublisherOrders();
  } catch (err) { toast(err.message, true); }
}

async function loadPublisherOrders() {
  try {
    const rows = await api('/api/admin/publisher-orders');
    document.getElementById('pubOrdersBody').innerHTML = rows.map((o) => `
      <tr>
        <td>#${Number(o.order_id)}</td><td>${escapeHtml(o.book_isbn)}</td><td>${escapeHtml(o.title)}</td><td>${escapeHtml(o.publisher_name)}</td>
        <td>${Number(o.quantity)}</td><td>${escapeHtml(new Date(o.order_date).toLocaleString())}</td>
        <td><span class="badge ${o.status === 'Confirmed' ? 'badge-ok' : 'badge-warn'}">${escapeHtml(o.status)}</span></td>
        <td>${o.status === 'Pending' ? `<button class="btn btn-success" onclick="confirmOrder(${Number(o.order_id)})">CONFIRM</button>` : '-'}</td>
      </tr>
    `).join('');
  } catch (err) { toast(err.message, true); }
}

async function confirmOrder(id) {
  try {
    const data = await api(`/api/admin/publisher-orders/${Number(id)}/confirm`, { method: 'PUT' });
    toast(data.message);
    loadPublisherOrders();
    loadAdminBooks();
  } catch (err) { toast(err.message, true); }
}

// ---------------- FALL 2026 REPORTS ----------------

async function runSalesPeriodReport() {
  document.getElementById('repSalesPeriod').textContent = '';
  const s = document.getElementById('rStartDate').value;
  const e = document.getElementById('rEndDate').value;
  try {
    const d = await api(`/api/admin/reports/sales-period?startDate=${encodeURIComponent(s)}&endDate=${encodeURIComponent(e)}`);
    document.getElementById('repSalesPeriod').innerHTML =
      `<p><b>Total Books Sold:</b> ${Number(d.total_books_sold)} &nbsp;|&nbsp; <b>Total Sales Price:</b> $${Number(d.total_sales_price).toFixed(2)}</p>`;
  } catch (err) { toast(err.message, true); }
}

async function runTopCustomersReport() {
  try {
    const rows = await api('/api/admin/reports/top-customers');
    document.getElementById('repTopCustomers').innerHTML = `<table>
      <thead><tr><th>Rank</th><th>Username</th><th>Customer Name</th><th>Email</th><th>Total Purchase Amount</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(r.username)}</td><td>${escapeHtml(r.customer_name)}</td><td>${escapeHtml(r.email)}</td><td>$${Number(r.total_spent).toFixed(2)}</td></tr>`).join('')}</tbody>
    </table>`;
  } catch (err) { toast(err.message, true); }
}

async function runTopBooksReport() {
  const cat = document.getElementById('rCategory').value;
  try {
    const rows = await api(`/api/admin/reports/top-books?category=${encodeURIComponent(cat)}`);
    if (rows.length === 0) { document.getElementById('repTopBooks').innerHTML = '<p>No sales in this category.</p>'; return; }
    document.getElementById('repTopBooks').innerHTML = `<table>
      <thead><tr><th>Rank</th><th>ISBN</th><th>Title</th><th>Category</th><th>Total Copies Sold</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(r.isbn)}</td><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.category)}</td><td>${Number(r.total_copies_sold)}</td></tr>`).join('')}</tbody>
    </table>`;
  } catch (err) { toast(err.message, true); }
}

async function runBookOrdersCountReport() {
  document.getElementById('repBookOrdersCount').textContent = '';
  const isbn = document.getElementById('rIsbn').value;
  try {
    const d = await api(`/api/admin/reports/book-orders-count?isbn=${encodeURIComponent(isbn)}`);
    document.getElementById('repBookOrdersCount').innerHTML =
      `<p><b>${escapeHtml(d.title)}</b> (${escapeHtml(d.isbn)}) — Replenishment Orders Placed: <b>${Number(d.times_ordered)}</b> (Total Units Ordered: <b>${Number(d.total_units_ordered)}</b>)</p>`;
  } catch (err) { toast(err.message, true); }
}

async function runPendingOrdersReport() {
  try {
    const rows = await api('/api/admin/reports/pending-orders');
    if (rows.length === 0) { document.getElementById('repPendingOrders').innerHTML = '<p>No pending publisher orders.</p>'; return; }
    document.getElementById('repPendingOrders').innerHTML = `<table>
      <thead><tr><th>Order ID</th><th>Book ISBN</th><th>Title</th><th>Publisher</th><th>Ordered Qty</th><th>Order Date</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>#${Number(r.order_id)}</td><td>${escapeHtml(r.book_isbn)}</td><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.publisher_name)}</td><td>${Number(r.ordered_quantity)}</td><td>${escapeHtml(new Date(r.order_date).toLocaleString())}</td></tr>`).join('')}</tbody>
    </table>`;
  } catch (err) { toast(err.message, true); }
}

init();
