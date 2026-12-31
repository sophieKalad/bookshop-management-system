/** V6 verification, no persistent data changes. Run against a fresh demo DB.
 * Uses DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME (or .env).
 */
const assert = require('node:assert/strict');
const pool = require('../db');
const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
let n = 0;
function pass(label) { console.log('PASS: ' + label); n++; }
async function reject(conn, sql, params, pattern, label) {
  await assert.rejects(conn.query(sql, params), pattern);
  pass(label);
}
(async () => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[seed]] = await conn.query("SELECT COUNT(*) AS n FROM CUSTOMER_ORDER");
    assert.equal(seed.n, 9);
    const [[bad]] = await conn.query("SELECT COUNT(*) AS n FROM CUSTOMER_ORDER co WHERE co.total_price <> COALESCE((SELECT SUM(quantity * price_at_purchase) FROM ORDER_ITEM WHERE order_id = co.id),0)");
    assert.equal(bad.n, 0); pass('All nine seeded orders reconcile');
    const [[trig]] = await conn.query('SELECT COUNT(*) AS n FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE()');
    assert.equal(trig.n, 16); pass('All sixteen triggers installed');
    const order = "INSERT INTO BOOK_ORDER (book_isbn,publisher_id,quantity,status) VALUES (?,?,20,?)";
    await reject(conn, order, ['978-0133970777',1,'Confirmed'], /must be Pending/, 'Reject new Confirmed publisher order');
    await reject(conn, order, ['978-0133970777',2,'Pending'], /Publisher does not match/, 'Reject mismatched publisher');
    await conn.query(order, ['978-0133970777',1,'Pending']); pass('Accept valid Pending publisher order');
    await reject(conn, "UPDATE BOOK_ORDER SET quantity=999 WHERE id=3", [], /details cannot be modified|chk_book_order_qty/, 'Reject pending replenishment quantity edit');
    await reject(conn, "UPDATE BOOK_ORDER SET publisher_id=2 WHERE id=3", [], /details cannot be modified/, 'Reject pending replenishment publisher edit');
    await reject(conn, "INSERT INTO BOOK_ORDER (book_isbn,publisher_id,quantity,status) VALUES ('978-0133970777',1,999,'Pending')", [], /chk_book_order_qty/, 'Reject non-fixed replenishment quantity on insert');
    await reject(conn, "DELETE FROM BOOK_ORDER WHERE id=3", [], /history cannot be deleted/, 'Protect publisher-order history');
    await reject(conn, "UPDATE CUSTOMER_ORDER SET total_price=1 WHERE id=1", [], /Finalized customer orders/, 'Reject direct edit of completed total');
    await reject(conn, "DELETE FROM ORDER_ITEM WHERE order_id=1", [], /cannot be deleted/, 'Reject deletion of completed order items');
    await reject(conn, "DELETE FROM CUSTOMER_ORDER WHERE id=1", [], /cannot be deleted/, 'Reject deletion of completed order parent');
    await reject(conn, "INSERT INTO ORDER_ITEM (order_id,book_isbn,quantity,price_at_purchase) VALUES (1,'978-0073523323',1,92.5)", [], /only be added to Pending/, 'Reject adding items to completed sale');
    await reject(conn, "INSERT INTO CUSTOMER_ORDER (user_id,total_price,status,cc_last4,cc_expiry) VALUES (2,0,'Completed','4242','08/29')", [], /must be Pending/, 'Reject direct insertion of empty completed sale');
    const newBook = "INSERT INTO BOOK (isbn,publisher_id,title,primary_author,publication_year,price,category,quantity_in_stock,threshold) VALUES ('978-0000000028',1,'Author test',?,2026,10,'Science',10,5)";
    await reject(conn, newBook, [''], /chk_book_valid/, 'Reject empty primary author');
    await reject(conn, newBook, [null], /cannot be null/, 'Reject NULL primary author');
    await reject(conn, "INSERT INTO BOOK (isbn,publisher_id,title,publication_year,price,category,quantity_in_stock,threshold) VALUES ('978-0000000035',1,'No author',2026,10,'Science',10,5)", [], /doesn't have a default value|chk_book_valid/, 'Reject missing primary author');
    await conn.query(newBook,['Primary Author']); pass('Accept book with one primary author');
    await reject(conn, "UPDATE BOOK SET primary_author='' WHERE isbn='978-0000000028'", [], /chk_book_valid/, 'Reject removal of mandatory author');
    await reject(conn, "INSERT INTO BOOK_AUTHOR VALUES ('978-0000000028','Primary Author')", [], /duplicates the primary author/, 'Reject duplicate primary author as additional author');
    await conn.query("INSERT INTO BOOK_AUTHOR VALUES ('978-0000000028','Additional Author')");
    const [[listed]] = await conn.query("SELECT authors FROM book_catalog_view WHERE isbn='978-0000000028'");
    assert.equal(listed.authors,'Primary Author, Additional Author'); pass('Catalog displays both authors');
    await reject(conn, "UPDATE BOOK_AUTHOR SET author_name='Primary Author' WHERE book_isbn='978-0000000028'", [], /duplicates the primary author/, 'Reject duplicate author update');
    await reject(conn, "UPDATE BOOK SET primary_author='Additional Author' WHERE isbn='978-0000000028'", [], /duplicates an additional author/, 'Reject primary author collision');
    await conn.query("DELETE FROM BOOK_AUTHOR WHERE book_isbn='978-0000000028'");
    const [[alone]] = await conn.query("SELECT authors FROM book_catalog_view WHERE isbn='978-0000000028'");
    assert.equal(alone.authors,'Primary Author'); pass('Removing additional authors retains mandatory author');
    await reject(conn, "INSERT INTO CART_ITEM (cart_id,book_isbn,quantity) VALUES (2,'978-0000000028',11)", [], /exceeds current stock/, 'Reject excessive cart insert');
    await conn.query("INSERT INTO CART_ITEM (cart_id,book_isbn,quantity) VALUES (2,'978-0000000028',1)");
    await reject(conn, "UPDATE CART_ITEM SET quantity=11 WHERE cart_id=2 AND book_isbn='978-0000000028'", [], /exceeds current stock/, 'Reject excessive cart update');
    const cust = "INSERT INTO CUSTOMER_ORDER (user_id,total_price,cc_last4,cc_expiry) VALUES (2,999,?,?)";
    await reject(conn, cust, ['abcd','08/29'], /chk_cust_order_card/, 'Reject invalid stored card suffix');
    await reject(conn, cust, ['4242','13/29'], /chk_cust_order_card/, 'Reject invalid stored expiry');
    const [res] = await conn.query(cust, ['4242','08/29']);
    const id = res.insertId;
    const total = async () => Number((await conn.query('SELECT total_price FROM CUSTOMER_ORDER WHERE id=?',[id]))[0][0].total_price);
    assert.equal(await total(),0); pass('New order starts at zero regardless of supplied total');
    await reject(conn, 'UPDATE CUSTOMER_ORDER SET total_price=1 WHERE id=?', [id], /calculated by the database/, 'Reject falsified Pending order total');
    await reject(conn, "UPDATE CUSTOMER_ORDER SET status='Completed' WHERE id=?", [id], /must contain at least one item/, 'Reject completing empty order');
    await conn.query('INSERT INTO ORDER_ITEM (order_id,book_isbn,quantity,price_at_purchase) VALUES (?,?,?,?),(?,?,?,?)',
      [id,'978-0133970777',2,85,id,'978-0073523323',1,92.50]);
    assert.equal(await total(),0); pass('Pending order total is not user-writable before finalization');
    await conn.query("UPDATE CUSTOMER_ORDER SET status='Completed' WHERE id=?", [id]);
    const [[done]] = await conn.query('SELECT status,total_price FROM CUSTOMER_ORDER WHERE id=?',[id]);
    assert.equal(done.status,'Completed'); assert.equal(Number(done.total_price),262.50); pass('Finalize purchase: database computes exact total across two lines');
    await reject(conn, 'UPDATE ORDER_ITEM SET quantity=3 WHERE order_id=?', [id], /Sold items cannot be modified/, 'Reject sold-item update');
    await conn.rollback();
  } finally { await conn.rollback(); conn.release(); }
  for (const user of ['admin','marc']) {
    const login = await fetch(BASE+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user,password:user+'123'})});
    assert.equal(login.status,200);
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const get=async(path)=>(await fetch(BASE+path,{headers:{Cookie:cookie}}));
    let r=await get('/api/books?field=year&query=2019'); assert.equal(r.status,200);
    let books=await r.json();assert.equal(books.length,3);assert(books.every(b=>b.publication_year===2019));pass(user+': exact publication year');
    r=await get('/api/books?field=price&query=33');assert.equal(r.status,200);
    books=await r.json();assert.equal(books.length,2);assert(books.every(b=>Number(b.price)<=33));pass(user+': maximum price inclusive');
    r=await get('/api/books?field=year&query=not-a-year');assert.equal(r.status,400);pass(user+': reject invalid year');
    r=await get('/api/books?field=price&query=-1');assert.equal(r.status,400);pass(user+': reject invalid maximum price');
    if(user==='admin') for(const category of ['Science','Art','Religion','History','Geography']){
      r=await get('/api/admin/reports/top-books?category='+category);assert.equal(r.status,200);
      const rows=await r.json();assert.equal(rows.length,3);assert(rows.every(x=>x.category===category && Number(x.total_copies_sold)>0));pass('Three sold titles in '+category);
    }
  }
  console.log('All '+n+' V6 integrity and search checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>pool.end());
