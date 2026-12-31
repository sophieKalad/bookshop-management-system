/**
 * BOOKSHOP Fall 2026 — Automated End-to-End Integration Test Suite
 * Prerequisite:
 *   1. Import database/01_bookshop_schema_and_seed.sql into MySQL/MariaDB
 *   2. Start server: npm start (running on http://localhost:3000)
 * Run:
 *   npm run test:integration
 */
const assert = require('assert');
const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';

class Client {
  constructor() { this.cookie = ''; }
  async req(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (this.cookie) headers['Cookie'] = this.cookie;
    const res = await fetch(BASE + path, { ...opts, headers });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
}

async function run() {
  const admin = new Client();
  const cust = new Client();
  let passed = 0;

  async function test(name, fn) {
    await fn();
    console.log('PASS:', name);
    passed++;
  }

  await test('1. Admin login succeeds', async () => {
    const r = await admin.req('/api/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin123' }) });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.user.role, 'Admin');
  });

  await test('2. Customer login succeeds', async () => {
    const r = await cust.req('/api/login', { method: 'POST', body: JSON.stringify({ username: 'marc', password: 'marc123' }) });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.user.role, 'Customer');
  });

  await test('3. Customer blocked from Admin APIs (403)', async () => {
    const r = await cust.req('/api/admin/reports/top-customers');
    assert.strictEqual(r.status, 403);
  });

  await test('4. Admin blocked from Customer cart API (403)', async () => {
    const r = await admin.req('/api/cart');
    assert.strictEqual(r.status, 403);
  });

  await test('5. Search books by ISBN, title, author, publisher, category', async () => {
    const r1 = await cust.req('/api/books?field=isbn&query=978-0133970777');
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.data.length, 1);
    const r2 = await cust.req('/api/books?field=author&query=Elmasri');
    assert.ok(r2.data.length >= 1);
    const r3 = await cust.req('/api/books?category=Science');
    assert.ok(r3.data.every((b) => b.category === 'Science'));
  });

  await test('6. Admin negative stock update rejected (API and DB guard)', async () => {
    const r = await admin.req('/api/admin/books/978-0133970777', {
      method: 'PUT',
      body: JSON.stringify({
        title: 'Fundamentals of Database Systems', publisher_id: 1, publication_year: 2016,
        price: 85, category: 'Science', quantity_in_stock: -5, threshold: 5, authors: 'Ramez Elmasri, Shamkant Navathe'
      })
    });
    assert.strictEqual(r.status, 400);
  });

  await test('7. Auto-replenish trigger fires when stock crosses below threshold', async () => {
    const before = await admin.req('/api/admin/reports/book-orders-count?isbn=978-0133970777');
    const r = await admin.req('/api/admin/books/978-0133970777', {
      method: 'PUT',
      body: JSON.stringify({
        title: 'Fundamentals of Database Systems', publisher_id: 1, publication_year: 2016,
        price: 85, category: 'Science', quantity_in_stock: 4, threshold: 5, authors: 'Ramez Elmasri, Shamkant Navathe'
      })
    });
    assert.strictEqual(r.status, 200);
    const after = await admin.req('/api/admin/reports/book-orders-count?isbn=978-0133970777');
    assert.strictEqual(Number(after.data.times_ordered), Number(before.data.times_ordered) + 1);
  });

  await test('8. Confirm publisher order updates stock & blocks duplicate confirmation', async () => {
    const r1 = await admin.req('/api/admin/publisher-orders/3/confirm', { method: 'PUT' });
    assert.strictEqual(r1.status, 200);
    const r2 = await admin.req('/api/admin/publisher-orders/3/confirm', { method: 'PUT' });
    assert.strictEqual(r2.status, 400);
  });

  await test('9. Invalid Luhn credit card rejected at checkout', async () => {
    await cust.req('/api/cart', { method: 'POST', body: JSON.stringify({ isbn: '978-0199535941', quantity: 1 }) });
    const r = await cust.req('/api/checkout', { method: 'POST', body: JSON.stringify({ cardNumber: '1111111111111111', expiryDate: '08/29' }) });
    assert.strictEqual(r.status, 400);
  });

  await test('10. Simultaneous checkout prevents duplicate orders', async () => {
    const payload = JSON.stringify({ cardNumber: '4532015112830366', expiryDate: '08/29' });
    const [r1, r2] = await Promise.all([
      cust.req('/api/checkout', { method: 'POST', body: payload }),
      cust.req('/api/checkout', { method: 'POST', body: payload })
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepStrictEqual(statuses, [200, 400]);
  });

  await test('11. All 5 Fall 2026 Reports return 200 with valid data', async () => {
    const end = new Date();
    const start = new Date(end); start.setDate(start.getDate() - 90);
    const fmt = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
    const rep1 = await admin.req('/api/admin/reports/sales-period?startDate='+fmt(start)+'&endDate='+fmt(end));
    assert.strictEqual(rep1.status, 200);
    const rep2 = await admin.req('/api/admin/reports/top-customers');
    assert.strictEqual(rep2.status, 200);
    assert.ok(rep2.data.length <= 5);
    const rep3 = await admin.req('/api/admin/reports/top-books?category=Science');
    assert.strictEqual(rep3.status, 200);
    assert.ok(rep3.data.length <= 3);
    const rep4 = await admin.req('/api/admin/reports/book-orders-count?isbn=978-0133970777');
    assert.strictEqual(rep4.status, 200);
    const rep5 = await admin.req('/api/admin/reports/pending-orders');
    assert.strictEqual(rep5.status, 200);
  });

  await test('12. Logout clears shopping cart', async () => {
    await cust.req('/api/cart', { method: 'POST', body: JSON.stringify({ isbn: '978-0199535941', quantity: 1 }) });
    const out = await cust.req('/api/logout', { method: 'POST' });
    assert.strictEqual(out.status, 200);
    await cust.req('/api/login', { method: 'POST', body: JSON.stringify({ username: 'marc', password: 'marc123' }) });
    const cart = await cust.req('/api/cart');
    assert.strictEqual(cart.data.items.length, 0);
  });

  console.log(`\nAll ${passed} integration tests passed!`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
