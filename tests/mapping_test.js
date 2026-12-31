/* Lecture-aligned mapping checks on a fresh disposable database. No permanent writes. */
const assert = require('node:assert/strict');
const pool = require('../db');
let n=0;
function pass(label) { console.log('PASS: '+label); n++; }
(async()=>{
 const c=await pool.getConnection();
 try {
   for (const [table,cols] of [['CART_ITEM',['cart_id','book_isbn']],['ORDER_ITEM',['order_id','book_isbn']],['BOOK_AUTHOR',['book_isbn','author_name']]]) {
     const [rows]=await c.query("SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_NAME='PRIMARY' ORDER BY ORDINAL_POSITION",[table]);
     assert.deepEqual(rows.map(r=>r.COLUMN_NAME),cols); pass(table+' composite primary key matches mapping');
   }
   await c.beginTransaction();
   const isbn='978-0133970777';
   await c.query('INSERT INTO CART_ITEM(cart_id,book_isbn,quantity) VALUES(2,?,1)',[isbn]);
   await assert.rejects(c.query('INSERT INTO CART_ITEM(cart_id,book_isbn,quantity) VALUES(2,?,1)',[isbn]),/Duplicate entry/);pass('Composite cart key rejects duplicate pair');
   await c.query('UPDATE SHOPPING_CART SET id=9999 WHERE id=2');
   const [[cart]]=await c.query('SELECT quantity FROM CART_ITEM WHERE cart_id=9999 AND book_isbn=?',[isbn]);assert.equal(cart.quantity,1);pass('Cart foreign key cascades parent ID update');
   await c.query('DELETE FROM SHOPPING_CART WHERE id=9999');
   const [[empty]]=await c.query('SELECT COUNT(*) n FROM CART_ITEM WHERE cart_id=9999');assert.equal(empty.n,0);pass('Cart foreign key cascades parent deletion');
   const [order]=await c.query("INSERT INTO CUSTOMER_ORDER(user_id,total_price,status,cc_last4,cc_expiry) VALUES(2,0,'Pending','1234','08/29')");
   await c.query('INSERT INTO ORDER_ITEM(order_id,book_isbn,quantity,price_at_purchase) VALUES(?,?,1,10)',[order.insertId,isbn]);
   await assert.rejects(c.query('INSERT INTO ORDER_ITEM(order_id,book_isbn,quantity,price_at_purchase) VALUES(?,?,1,10)',[order.insertId,isbn]),/Duplicate entry/);pass('Composite order key rejects duplicate pair');
   await c.query("UPDATE CUSTOMER_ORDER SET status='Completed' WHERE id=?",[order.insertId]);
   await assert.rejects(c.query('DELETE FROM CUSTOMER_ORDER WHERE id=?',[order.insertId]),/cannot be deleted/);pass('History protection retained instead of cascade deletion');
   await c.rollback();
 } finally {await c.rollback();c.release();}
 console.log('All '+n+' mapping checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>pool.end());
