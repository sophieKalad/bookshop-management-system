const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const path = require('path');
require('dotenv').config();

const pool = require('./db');
const validation = require('./public/validation');

const app = express();
const PORT = process.env.PORT || 3000;
const VALID_CATEGORIES = ['Science', 'Art', 'Religion', 'History', 'Geography'];

app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'cse376_bookshop_fall2026_dev_secret',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 4 }
  })
);

// ---------------- SECURITY & VALIDATION HELPERS ----------------

function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plainPassword, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, keyHex] = parts;
  const derivedBuf = crypto.scryptSync(String(plainPassword), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derivedBuf.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, keyBuf);
}

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isValidDateString(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str.trim())) return false;
  const d = new Date(str.trim() + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(str.trim());
}

function parseStrictInt(val) {
  if (val === '' || val === null || val === undefined) return NaN;
  const num = Number(val);
  return validation.integer(val, -2147483648) ? num : NaN;
}

function isValidLuhn(cardDigits) {
  if (!/^\d{16}$/.test(cardDigits)) return false;
  // Reject obviously invalid repeated digits (e.g. 0000000000000000, 1111111111111111)
  if (/^(\d)\1{15}$/.test(cardDigits)) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = cardDigits.length - 1; i >= 0; i--) {
    let digit = Number(cardDigits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

// Shared rules are evaluated after role checks, before any write.
function validateInput(req, res, next) {
  const issue = validation.validate(req.method, req.path, req.body === undefined ? {} : req.body, req.query);
  if (issue) return res.status(400).json(issue);
  next();
}

// ---------------- AUTH MIDDLEWARES ----------------

function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'Admin') {
    return res.status(403).json({ error: 'Administrator privileges required.' });
  }
  next();
}

function requireCustomer(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  if (req.session.user.role !== 'Customer') {
    return res.status(403).json({ error: 'This operation is available to Customer accounts only.' });
  }
  next();
}

async function getOrCreateCartId(connOrPool, userId) {
  const [rows] = await connOrPool.query('SELECT id FROM SHOPPING_CART WHERE user_id = ?', [userId]);
  if (rows.length > 0) return rows[0].id;
  const [res] = await connOrPool.query('INSERT INTO SHOPPING_CART (user_id) VALUES (?)', [userId]);
  return res.insertId;
}

// ============================================================================
// AUTHENTICATION & PROFILE (Part 2)
// ============================================================================

app.get('/api/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

app.post('/api/signup', validateInput, async (req, res) => {
  const { username, password, first_name, last_name, email, phone, shipping_address } = req.body;
  if (
    !isNonEmptyString(username) || !isNonEmptyString(password) ||
    !isNonEmptyString(first_name) || !isNonEmptyString(last_name) ||
    !isValidEmail(email) || !isNonEmptyString(phone) || !isNonEmptyString(shipping_address)
  ) {
    return res.status(400).json({ error: 'All registration fields are required and email must be valid.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
  }

  const passwordHash = hashPassword(password);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO USER (username, password, first_name, last_name, email, phone, shipping_address, role)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Customer')`,
      [username.trim(), passwordHash, first_name.trim(), last_name.trim(), email.trim(), phone.trim(), shipping_address.trim()]
    );
    await conn.query('INSERT INTO SHOPPING_CART (user_id) VALUES (?)', [result.insertId]);
    await conn.commit();

    const newUser = {
      id: result.insertId,
      username: username.trim(),
      first_name: first_name.trim(),
      last_name: last_name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      shipping_address: shipping_address.trim(),
      role: 'Customer'
    };
    req.session.user = newUser;
    res.status(201).json({ message: 'Account created successfully.', user: newUser });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Username or email is already registered.' });
    }
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.post('/api/login', validateInput, async (req, res) => {
  const { username, password } = req.body;
  if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  try {
    const [rows] = await pool.query(
      `SELECT id, username, password, first_name, last_name, email, phone, shipping_address, role
       FROM USER
       WHERE username = ?`,
      [username.trim()]
    );
    if (rows.length === 0 || !verifyPassword(password, rows[0].password)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }
    const { password: _, ...safeUser } = rows[0];
    req.session.user = safeUser;
    res.json({ message: 'Login successful.', user: safeUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Part 2.6: Logout clears all items in the user's current shopping cart
app.post('/api/logout', async (req, res) => {
  try {
    if (req.session.user) {
      await pool.query(
        `DELETE ci FROM CART_ITEM ci
         JOIN SHOPPING_CART sc ON ci.cart_id = sc.id
         WHERE sc.user_id = ?`,
        [req.session.user.id]
      );
    }
    req.session.destroy(() => {
      res.json({ message: 'Logged out successfully. Shopping cart cleared.' });
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Part 2.1: Edit personal information
app.put('/api/profile', requireLogin, validateInput, async (req, res) => {
  const { first_name, last_name, email, phone, shipping_address } = req.body;
  const userId = req.session.user.id;
  if (
    !isNonEmptyString(first_name) || !isNonEmptyString(last_name) ||
    !isValidEmail(email) || !isNonEmptyString(phone) || !isNonEmptyString(shipping_address)
  ) {
    return res.status(400).json({ error: 'All profile fields are required and email must be valid.' });
  }
  try {
    await pool.query(
      `UPDATE USER
       SET first_name = ?, last_name = ?, email = ?, phone = ?, shipping_address = ?
       WHERE id = ?`,
      [first_name.trim(), last_name.trim(), email.trim(), phone.trim(), shipping_address.trim(), userId]
    );
    req.session.user = {
      ...req.session.user,
      first_name: first_name.trim(),
      last_name: last_name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      shipping_address: shipping_address.trim()
    };
    res.json({ message: 'Profile updated successfully.', user: req.session.user });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Email is already in use.' });
    }
    res.status(500).json({ error: err.message });
  }
});

// Part 2.1: Change password (hashed with scrypt)
app.put('/api/profile/password', requireLogin, validateInput, async (req, res) => {
  const { newPassword, confirmPassword } = req.body;
  if (!isNonEmptyString(newPassword) || newPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match.' });
  }
  try {
    const newHash = hashPassword(newPassword);
    await pool.query('UPDATE USER SET password = ? WHERE id = ?', [newHash, req.session.user.id]);
    res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// BOOK SEARCH & PUBLISHERS (Part 1.5 & Part 2.2)
// ============================================================================

app.get('/api/publishers', requireLogin, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM PUBLISHER ORDER BY name');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/publishers', requireAdmin, validateInput, async (req, res) => {
  const { name, address, phone } = req.body;
  if (!isNonEmptyString(name) || !isNonEmptyString(address) || !isNonEmptyString(phone)) {
    return res.status(400).json({ error: 'Publisher name, address, and phone are required.' });
  }
  try {
    const [result] = await pool.query(
      'INSERT INTO PUBLISHER (name, address, phone) VALUES (?, ?, ?)',
      [name.trim(), address.trim(), phone.trim()]
    );
    res.status(201).json({ message: 'Publisher added successfully.', id: result.insertId });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Publisher with this name already exists.' });
    }
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/books', requireLogin, validateInput, async (req, res) => {
  const { query, field, category, isbn, title, author, publisher } = req.query;
  const conditions = [];
  const params = [];

  if (query && query.trim() !== '') {
    const q = `%${query.trim()}%`;
    if (field === 'isbn') {
      conditions.push('isbn LIKE ?');
      params.push(q);
    } else if (field === 'author') {
      conditions.push('authors LIKE ?');
      params.push(q);
    } else if (field === 'publisher') {
      conditions.push('publisher_name LIKE ?');
      params.push(q);
    } else if (field === 'category') {
      conditions.push('category LIKE ?');
      params.push(q);
    } else if (field === 'year') {
      const year = parseStrictInt(query.trim());
      if (!Number.isInteger(year) || year < 1450 || year > 2100) {
        return res.status(400).json({ error: 'Enter a publication year between 1450 and 2100.' });
      }
      conditions.push('publication_year = ?');
      params.push(year);
    } else if (field === 'price') {
      const maxPrice = Number(query.trim());
      if (!Number.isFinite(maxPrice) || maxPrice < 0) {
        return res.status(400).json({ error: 'Enter a non-negative maximum price.' });
      }
      conditions.push('price <= ?');
      params.push(maxPrice);
    } else if (field === 'title') {
      conditions.push('title LIKE ?');
      params.push(q);
    } else {
      conditions.push('(title LIKE ? OR isbn LIKE ? OR authors LIKE ? OR publisher_name LIKE ?)');
      params.push(q, q, q, q);
    }
  }
  if (category && category.trim() !== '') {
    if (!VALID_CATEGORIES.includes(category.trim())) {
      return res.status(400).json({ error: 'Invalid category filter.' });
    }
    conditions.push('category = ?');
    params.push(category.trim());
  }
  if (isbn && isbn.trim() !== '') {
    conditions.push('isbn LIKE ?');
    params.push(`%${isbn.trim()}%`);
  }
  if (title && title.trim() !== '') {
    conditions.push('title LIKE ?');
    params.push(`%${title.trim()}%`);
  }
  if (author && author.trim() !== '') {
    conditions.push('authors LIKE ?');
    params.push(`%${author.trim()}%`);
  }
  if (publisher && publisher.trim() !== '') {
    conditions.push('publisher_name LIKE ?');
    params.push(`%${publisher.trim()}%`);
  }

  let sql = 'SELECT * FROM book_catalog_view';
  if (conditions.length > 0) sql += ' WHERE ' + conditions.join(' AND ');
  sql += ' ORDER BY title';

  try {
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// ADMIN BOOK MANAGEMENT & PUBLISHER ORDERS (Part 1.1 - 1.4)
// ============================================================================

app.post('/api/admin/books', requireAdmin, validateInput, async (req, res) => {
  const { isbn, title, publisher_id, publication_year, price, category, quantity_in_stock, threshold, authors } = req.body;

  const pubId = parseStrictInt(publisher_id);
  const pubYear = parseStrictInt(publication_year);
  const stockQty = parseStrictInt(quantity_in_stock);
  const minThreshold = parseStrictInt(threshold);
  const numPrice = Number(price);

  if (!isNonEmptyString(isbn) || !isNonEmptyString(title) || !isNonEmptyString(authors)) {
    return res.status(400).json({ error: 'ISBN, title, and at least one author are required.' });
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Invalid category. Must be Science, Art, Religion, History, or Geography.' });
  }
  if (Number.isNaN(pubId) || pubId <= 0) {
    return res.status(400).json({ error: 'Valid publisher is required.' });
  }
  if (Number.isNaN(pubYear) || pubYear < 1450 || pubYear > 2100) {
    return res.status(400).json({ error: 'Publication year must be an integer between 1450 and 2100.' });
  }
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    return res.status(400).json({ error: 'Price must be a positive number.' });
  }
  if (Number.isNaN(stockQty) || stockQty < 0) {
    return res.status(400).json({ error: 'Stock quantity must be a non-negative integer.' });
  }
  if (Number.isNaN(minThreshold) || minThreshold < 0) {
    return res.status(400).json({ error: 'Threshold must be a non-negative integer.' });
  }

  const authorList = [...new Set(String(authors).split(',').map((a) => a.trim()).filter(Boolean))];
  if (authorList.length === 0) {
    return res.status(400).json({ error: 'Please specify at least one valid author.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [publisher] = await conn.query('SELECT id FROM PUBLISHER WHERE id = ?', [pubId]);
    if (!publisher.length) { await conn.rollback(); return res.status(400).json({field:'publisher_id',error:'Selected publisher does not exist.'}); }
    await conn.query(
      `INSERT INTO BOOK (isbn, publisher_id, title, primary_author, publication_year, price, category, quantity_in_stock, threshold)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [isbn.trim(), pubId, title.trim(), authorList[0], pubYear, numPrice, category, stockQty, minThreshold]
    );
    for (const author of authorList.slice(1)) {
      await conn.query('INSERT INTO BOOK_AUTHOR (book_isbn, author_name) VALUES (?, ?)', [isbn.trim(), author]);
    }
    await conn.commit();
    res.status(201).json({ message: 'Book added successfully.' });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'A book with this ISBN already exists.' });
    }
    res.status(400).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.put('/api/admin/books/:isbn', requireAdmin, validateInput, async (req, res) => {
  const { isbn } = req.params;
  if (!validation.isbn(isbn)) return res.status(400).json({error: 'Invalid ISBN format.'});
  const { title, publisher_id, publication_year, price, category, quantity_in_stock, threshold, authors } = req.body;

  const pubId = parseStrictInt(publisher_id);
  const pubYear = parseStrictInt(publication_year);
  const stockQty = parseStrictInt(quantity_in_stock);
  const minThreshold = parseStrictInt(threshold);
  const numPrice = Number(price);

  if (!isNonEmptyString(title)) {
    return res.status(400).json({ error: 'Book title cannot be empty.' });
  }
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Invalid category.' });
  }
  if (Number.isNaN(pubId) || pubId <= 0) {
    return res.status(400).json({ error: 'Valid publisher is required.' });
  }
  if (Number.isNaN(pubYear) || pubYear < 1450 || pubYear > 2100) {
    return res.status(400).json({ error: 'Publication year must be an integer between 1450 and 2100.' });
  }
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    return res.status(400).json({ error: 'Price must be a positive number.' });
  }
  if (Number.isNaN(stockQty)) {
    return res.status(400).json({ error: 'Stock quantity must be an integer.' });
  }
  if (Number.isNaN(minThreshold) || minThreshold < 0) {
    return res.status(400).json({ error: 'Threshold must be a non-negative integer.' });
  }

  let authorList = null;
  if (authors !== undefined) {
    authorList = [...new Set(String(authors).split(',').map((a) => a.trim()).filter(Boolean))];
    if (authorList.length === 0) {
      return res.status(400).json({ error: 'A book must have at least one valid author.' });
    }
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [existingBook] = await conn.query('SELECT isbn FROM BOOK WHERE isbn = ? FOR UPDATE', [isbn]);
    if (!existingBook.length) {
      await conn.rollback();
      return res.status(404).json({ error: 'Book not found.' });
    }
    const [publisher] = await conn.query('SELECT id FROM PUBLISHER WHERE id = ?', [pubId]);
    if (!publisher.length) { await conn.rollback(); return res.status(400).json({field:'publisher_id',error:'Selected publisher does not exist.'}); }
    if (authorList !== null) {
      await conn.query('DELETE FROM BOOK_AUTHOR WHERE book_isbn = ?', [isbn]);
    }
    // The DB trigger independently protects direct SQL updates.
    const [result] = await conn.query(
      `UPDATE BOOK
       SET title = ?, publisher_id = ?, primary_author = COALESCE(?, primary_author), publication_year = ?, price = ?, category = ?, quantity_in_stock = ?, threshold = ?
       WHERE isbn = ?`,
      [title.trim(), pubId, authorList === null ? null : authorList[0], pubYear, numPrice, category, stockQty, minThreshold, isbn]
    );
    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Book not found.' });
    }
    if (authorList !== null) {
      for (const author of authorList.slice(1)) {
        await conn.query('INSERT INTO BOOK_AUTHOR (book_isbn, author_name) VALUES (?, ?)', [isbn, author]);
      }
    }
    await conn.commit();
    res.json({ message: 'Book updated successfully.' });
  } catch (err) {
    await conn.rollback();
    res.status(400).json({ error: err.message });
  } finally {
    conn.release();
  }
});

app.get('/api/admin/publisher-orders', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT bo.id AS order_id, bo.book_isbn, b.title, p.name AS publisher_name,
              bo.quantity, bo.order_date, bo.status
       FROM BOOK_ORDER bo
       JOIN BOOK b ON bo.book_isbn = b.isbn
       JOIN PUBLISHER p ON bo.publisher_id = p.id
       ORDER BY bo.order_date DESC, bo.id DESC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/publisher-orders/:id/confirm', requireAdmin, async (req, res) => {
  const orderId = parseStrictInt(req.params.id);
  if (Number.isNaN(orderId) || orderId <= 0) {
    return res.status(400).json({ error: 'Invalid order ID.' });
  }
  try {
    await pool.query('CALL sp_confirm_publisher_order(?)', [orderId]);
    res.json({ message: 'Publisher order confirmed! Stock updated automatically.' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ============================================================================
// FALL 2026 SYSTEM REPORTS (Part 1.II.6 a - e)
// ============================================================================

// Report 1 (6a): Total sales in a specific time period
app.get('/api/admin/reports/sales-period', requireAdmin, validateInput, async (req, res) => {
  const { startDate, endDate } = req.query;
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
    return res.status(400).json({ error: 'Valid startDate and endDate (YYYY-MM-DD) are required.' });
  }
  if (startDate > endDate) {
    return res.status(400).json({ error: 'startDate cannot be after endDate.' });
  }
  try {
    const [resultSets] = await pool.query('CALL sp_report_sales_period(?, ?)', [startDate, endDate]);
    res.json(resultSets[0][0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Report 2 (6b): Top 5 Customers (Last 3 Months)
app.get('/api/admin/reports/top-customers', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT u.id AS user_id, u.username,
              CONCAT(u.first_name, ' ', u.last_name) AS customer_name,
              u.email, SUM(co.total_price) AS total_spent
       FROM USER u
       JOIN CUSTOMER_ORDER co ON u.id = co.user_id
       WHERE co.status = 'Completed'
         AND co.order_date >= DATE_SUB(NOW(), INTERVAL 3 MONTH)
       GROUP BY u.id, u.username, u.first_name, u.last_name, u.email
       ORDER BY total_spent DESC
       LIMIT 5`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Report 3 (6c): Top 3 Selling Books in a Specific Category
app.get('/api/admin/reports/top-books', requireAdmin, validateInput, async (req, res) => {
  const { category } = req.query;
  if (!VALID_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Valid category is required.' });
  }
  try {
    const [resultSets] = await pool.query('CALL sp_report_top3_books_by_category(?)', [category]);
    res.json(resultSets[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Report 4 (6d): Total Number of Times a Specific Book Has Been Ordered
app.get('/api/admin/reports/book-orders-count', requireAdmin, validateInput, async (req, res) => {
  const { isbn } = req.query;
  if (!isNonEmptyString(isbn)) return res.status(400).json({ error: 'ISBN is required.' });
  try {
    const [rows] = await pool.query(
      `SELECT b.isbn, b.title,
              fn_book_replenishment_count(b.isbn) AS times_ordered,
              COALESCE(SUM(bo.quantity), 0) AS total_units_ordered
       FROM BOOK b
       LEFT OUTER JOIN BOOK_ORDER bo ON b.isbn = bo.book_isbn
       WHERE b.isbn = ?
       GROUP BY b.isbn, b.title`,
      [isbn.trim()]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Book not found.' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Report 5 (6e): Pending (Unconfirmed) Publisher Orders (uses historical bo.publisher_id)
app.get('/api/admin/reports/pending-orders', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT bo.id AS order_id, bo.book_isbn, b.title, p.name AS publisher_name,
              bo.quantity AS ordered_quantity, bo.order_date
       FROM BOOK_ORDER bo
       JOIN BOOK b ON bo.book_isbn = b.isbn
       JOIN PUBLISHER p ON bo.publisher_id = p.id
       WHERE bo.status = 'Pending'
       ORDER BY bo.order_date DESC, bo.id DESC`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// CUSTOMER SHOPPING CART, CONCURRENCY-SAFE CHECKOUT & ORDERS (Part 2.3 - 2.5)
// ============================================================================

app.get('/api/cart', requireCustomer, async (req, res) => {
  try {
    const cartId = await getOrCreateCartId(pool, req.session.user.id);
    const [items] = await pool.query(
      `SELECT ci.book_isbn AS isbn, b.title, b.price AS unit_price,
              ci.quantity, (b.price * ci.quantity) AS subtotal, b.quantity_in_stock
       FROM CART_ITEM ci
       JOIN BOOK b ON ci.book_isbn = b.isbn
       WHERE ci.cart_id = ?`,
      [cartId]
    );
    const total = items.reduce((sum, item) => sum + Number(item.subtotal), 0);
    const count = items.reduce((sum, item) => sum + Number(item.quantity), 0);
    res.json({ items, total: Number(total.toFixed(2)), count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cart', requireCustomer, validateInput, async (req, res) => {
  const { isbn, quantity } = req.body;
  const qty = parseStrictInt(quantity === undefined ? 1 : quantity);
  if (!isNonEmptyString(isbn) || Number.isNaN(qty) || qty <= 0) {
    return res.status(400).json({ error: 'Valid ISBN and positive integer quantity are required.' });
  }
  try {
    const [books] = await pool.query('SELECT quantity_in_stock FROM BOOK WHERE isbn = ?', [isbn.trim()]);
    if (books.length === 0) return res.status(404).json({ error: 'Book not found.' });

    const cartId = await getOrCreateCartId(pool, req.session.user.id);
    const [existing] = await pool.query(
      'SELECT quantity FROM CART_ITEM WHERE cart_id = ? AND book_isbn = ?',
      [cartId, isbn.trim()]
    );
    const inCart = existing.length > 0 ? Number(existing[0].quantity) : 0;
    if (inCart + qty > books[0].quantity_in_stock) {
      return res.status(400).json({ error: `Only ${books[0].quantity_in_stock} copy(ies) available in stock.` });
    }

    await pool.query(
      `INSERT INTO CART_ITEM (cart_id, book_isbn, quantity)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)`,
      [cartId, isbn.trim(), qty]
    );
    res.json({ message: 'Added to cart.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cart/:isbn', requireCustomer, async (req, res) => {
  if (!validation.isbn(req.params.isbn)) return res.status(400).json({error:'Invalid ISBN format.'});
  try {
    const cartId = await getOrCreateCartId(pool, req.session.user.id);
    await pool.query('DELETE FROM CART_ITEM WHERE cart_id = ? AND book_isbn = ?', [cartId, req.params.isbn]);
    res.json({ message: 'Removed from cart.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Part 2.4: Transactional & Concurrency-Safe Checkout with Luhn Validation
app.post('/api/checkout', requireCustomer, validateInput, async (req, res) => {
  const { cardNumber, expiryDate } = req.body;
  const cleanCard = String(cardNumber || '').replace(/\s|-/g, '');
  if (!isValidLuhn(cleanCard)) {
    return res.status(400).json({ error: 'Invalid credit card number (must be a valid 16-digit Luhn card).' });
  }

  const expMatch = String(expiryDate || '').trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
  if (!expMatch) {
    return res.status(400).json({ error: 'Expiry date must be in MM/YY format.' });
  }
  const expMonth = Number(expMatch[1]);
  const expYear = 2000 + Number(expMatch[2]);
  const now = new Date();
  if (expYear < now.getFullYear() || (expYear === now.getFullYear() && expMonth < now.getMonth() + 1)) {
    return res.status(400).json({ error: 'Credit card is expired.' });
  }

  const userId = req.session.user.id;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Lock the user's shopping cart row to prevent simultaneous duplicate checkouts
    const [cartRows] = await conn.query(
      'SELECT id FROM SHOPPING_CART WHERE user_id = ? FOR UPDATE',
      [userId]
    );
    if (cartRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Shopping cart is empty.' });
    }
    const cartId = cartRows[0].id;

    // Lock cart items and corresponding BOOK rows in deterministic ISBN order to prevent deadlocks
    const [cartItems] = await conn.query(
      `SELECT ci.book_isbn, ci.quantity, b.price, b.quantity_in_stock, b.title
       FROM CART_ITEM ci
       JOIN BOOK b ON ci.book_isbn = b.isbn
       WHERE ci.cart_id = ?
       ORDER BY ci.book_isbn ASC
       FOR UPDATE`,
      [cartId]
    );

    if (cartItems.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Shopping cart is empty.' });
    }

    for (const item of cartItems) {
      if (item.quantity_in_stock < item.quantity) {
        await conn.rollback();
        return res.status(400).json({
          error: `Insufficient stock for "${item.title}" (requested ${item.quantity}, available ${item.quantity_in_stock}).`
        });
      }
    }

    for (const item of cartItems) {
      await conn.query(
        'UPDATE BOOK SET quantity_in_stock = quantity_in_stock - ? WHERE isbn = ?',
        [item.quantity, item.book_isbn]
      );
    }

    const [orderRes] = await conn.query(
      `INSERT INTO CUSTOMER_ORDER (user_id, order_date, total_price, status, cc_last4, cc_expiry)
       VALUES (?, NOW(), 0, 'Pending', ?, ?)`,
      [userId, cleanCard.slice(-4), expiryDate.trim()]
    );
    const orderId = orderRes.insertId;

    for (const item of cartItems) {
      await conn.query(
        `INSERT INTO ORDER_ITEM (order_id, book_isbn, quantity, price_at_purchase)
         VALUES (?, ?, ?, ?)`,
        [orderId, item.book_isbn, item.quantity, item.price]
      );
    }

    await conn.query("UPDATE CUSTOMER_ORDER SET status = 'Completed' WHERE id = ?", [orderId]);
    const [[savedOrder]] = await conn.query('SELECT total_price FROM CUSTOMER_ORDER WHERE id = ?', [orderId]);
    await conn.query('DELETE FROM CART_ITEM WHERE cart_id = ?', [cartId]);
    await conn.commit();
    res.json({ message: 'Thank you for your purchase!', order_id: orderId, total_price: String(savedOrder.total_price) });
  } catch (err) {
    await conn.rollback();
    res.status(400).json({ error: err.message });
  } finally {
    conn.release();
  }
});

// Part 2.5: View Past Orders
app.get('/api/orders/history', requireCustomer, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT co.id AS order_id, co.order_date, co.total_price, co.status,
              oi.book_isbn AS isbn, b.title, oi.quantity, oi.price_at_purchase
       FROM CUSTOMER_ORDER co
       JOIN ORDER_ITEM oi ON co.id = oi.order_id
       JOIN BOOK b ON oi.book_isbn = b.isbn
       WHERE co.user_id = ? AND co.status = 'Completed'
       ORDER BY co.order_date DESC, co.id DESC`,
      [req.session.user.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({error:'Invalid JSON request.'});
  if (err.type === 'entity.too.large') return res.status(413).json({error:'Request is too large.'});
  console.error(err);
  res.status(500).json({error:'An unexpected server error occurred.'});
});

app.listen(PORT, () => {
  console.log(`BOOKSHOP Fall 2026 running at http://localhost:${PORT}`);
});
