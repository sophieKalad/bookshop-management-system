/** Additional API integration tests. Start the app with a freshly imported demo DB.
 * Run: node tests/extra_api_test.js (TEST_BASE_URL optional).
 * WARNING: mutates the demo database; re-import seed before rerunning.
 */
const assert=require('node:assert/strict');
const BASE=process.env.TEST_BASE_URL || 'http://localhost:3000';
class Client {
  cookie='';
  async req(path,method='GET',body){
    const r=await fetch(BASE+path,{method,headers:{'Content-Type':'application/json',Cookie:this.cookie},...(body?{body:JSON.stringify(body)}:{})});
    const c=r.headers.get('set-cookie');if(c)this.cookie=c.split(';')[0];
    return [r.status,await r.json()];
  }
}
(async()=>{
  let a=new Client(),c=new Client(); let passed=0;
  const ok=(label)=>{console.log('PASS: '+label);passed++};
  const check=async(p,code,label)=>{let [s,d]=await p;assert.equal(s,code,JSON.stringify(d));ok(label);return d};
  await check(a.req('/api/login','POST',{username:'admin',password:'admin123'}),200,'Administrator login');
  await check(c.req('/api/signup','POST',{username:'audit_check',password:'hello123',first_name:'Audit',last_name:'Test',email:'audit_test@example.com',phone:'01000000000',shipping_address:'Test address'}),201,'Customer registration');
  await check(c.req('/api/profile','PUT',{first_name:'Audit2',last_name:'Test',email:'audit_test@example.com',phone:'01000000000',shipping_address:'Test address'}),200,'Profile editing');
  await check(c.req('/api/profile/password','PUT',{newPassword:'newpass123',confirmPassword:'newpass123'}),200,'Change password');
  await check(c.req('/api/logout','POST'),200,'Logout');
  await check(c.req('/api/login','POST',{username:'audit_check',password:'newpass123'}),200,'Login with updated password');
  const b={isbn:'978-0000000011',title:'Testing book',publisher_id:1,publication_year:2026,price:10,category:'Science',quantity_in_stock:10,threshold:5,authors:'Audit Author'};
  const [s,d]=await a.req('/api/admin/books','POST',b);assert.ok([200,201].includes(s),JSON.stringify(d));ok('Add book');
  let authorBooks=(await a.req('/api/books?isbn=978-0000000011'))[1];assert.equal(authorBooks[0].authors,'Audit Author');ok('Single mandatory author is searchable');
  await check(a.req('/api/admin/books/978-0000000011','PUT',{...b,authors:'Second Author, Audit Author'}),200,'Edit to multiple authors');
  authorBooks=(await a.req('/api/books?isbn=978-0000000011'))[1];assert.equal(authorBooks[0].authors,'Second Author, Audit Author');ok('Catalog displays edited multiple authors');
  await check(a.req('/api/admin/books/978-0000000011','PUT',{...b,authors:'Audit Author, Second Author'}),200,'Swap primary author atomically');
  authorBooks=(await a.req('/api/books?isbn=978-0000000011'))[1];assert.equal(authorBooks[0].authors,'Audit Author, Second Author');ok('Primary swap preserves both author names');
  await check(c.req('/api/cart','POST',{isbn:b.isbn,quantity:8}),200,'Add quantity to cart');
  await check(a.req('/api/admin/books/978-0000000011','PUT',{...b,quantity_in_stock:2}),200,'Reduce stock below threshold');
  await check(c.req('/api/checkout','POST',{cardNumber:'4532015112830366',expiryDate:'08/29'}),400,'Reject insufficient stock checkout');
  const cart=(await c.req('/api/cart'))[1];assert.equal(cart.items[0].quantity,8);ok('Failed checkout preserves cart');
  let hist=(await c.req('/api/orders/history'))[1];assert.equal(hist.length,0);ok('Failed checkout creates no order');
  const orders=(await a.req('/api/admin/reports/pending-orders'))[1];const pending=orders.find(o=>o.book_isbn===b.isbn);assert.ok(pending);assert.equal(pending.ordered_quantity,20);ok('Replenishment created with quantity 20');
  await check(a.req('/api/admin/publisher-orders/'+pending.order_id+'/confirm','PUT'),200,'Publisher confirmation');
  let books=(await a.req('/api/books?isbn=978-0000000011'))[1];assert.equal(books[0].quantity_in_stock,22);ok('Confirmation really adds 20 copies');
  await check(c.req('/api/checkout','POST',{cardNumber:'4532015112830366',expiryDate:'08/29'}),200,'Successful checkout');
  books=(await a.req('/api/books?isbn=978-0000000011'))[1];assert.equal(books[0].quantity_in_stock,14);ok('Checkout deducts 8 copies');
  hist=(await c.req('/api/orders/history'))[1];assert.equal(hist.length,1);assert.equal(Number(hist[0].total_price),80);ok('Purchased order correctly stored');
  console.log('All '+passed+' additional API checks passed.');
})().catch(e=>{console.error(e);process.exit(1)});
