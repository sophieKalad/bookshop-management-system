/* Fresh isolated demo database + running server required. Rollback direct SQL tests.
   API positive cases create test records; re-import seed before any other suite. */
const assert = require('node:assert/strict');
const pool = require('../db');
const BASE = process.env.TEST_BASE_URL || 'http://localhost:3000';
let n = 0;
function pass(label) { console.log('PASS: '+label); n++; }
class Client {
  cookie='';
  async req(path,method='GET',body) {
    const r=await fetch(BASE+path,{method,headers:{'Content-Type':'application/json',Cookie:this.cookie},...(body!==undefined?{body:JSON.stringify(body)}:{})});
    const c=r.headers.get('set-cookie'); if(c)this.cookie=c.split(';')[0];
    return {status:r.status,data:await r.json()};
  }
}
async function check(p,status,label,field) {
  const r=await p; assert.equal(r.status,status,JSON.stringify(r.data));
  if(status>=400){assert.equal(typeof r.data.error,'string');assert(r.data.error.length>0);}
  if(field) assert.equal(r.data.field,field,JSON.stringify(r.data));
  pass(label);return r.data;
}
(async()=>{
  const a=new Client(), c=new Client(), guest=new Client();
  await check(a.req('/api/login','POST',{username:'admin',password:'admin123'}),200,'Admin login');
  await check(c.req('/api/login','POST',{username:'marc',password:'marc123'}),200,'Customer login');
  for(const [body,field,label] of [
    [{username:'',password:'x'},'username','Empty username'],
    [{username:'admin',password:''},'password','Empty password'],
    [{username:['admin'],password:'admin123'},'username','Array username'],
    [{username:'admin',password:'x'.repeat(129)},'password','Oversized password']
  ]) await check(guest.req('/api/login','POST',body),400,label,field);
  await check(guest.req('/api/login','POST',{username:'admin',password:'wrong'}),401,'Wrong credentials');
  const b={isbn:'978-0000000042',title:'Validation book',publisher_id:1,publication_year:2026,price:25,category:'Science',quantity_in_stock:10,threshold:3,authors:'Test Author'};
  const invalidBooks=[
    ['isbn','not-an-isbn'],['isbn','978123'],['isbn','1234567890123'],['title','   '],['title','x'.repeat(201)],
    ['publisher_id',false],['publisher_id',1.5],['publisher_id',99999],
    ['publication_year',24000],['publication_year',1449],['publication_year',2026.5],['publication_year','2e3'],['publication_year',true],
    ['price',0],['price',-1],['price',25.001],['price','1e3'],['price',100000000],['price',true],['price',[]],
    ['category','Other'],['quantity_in_stock',-1],['quantity_in_stock',1.5],['quantity_in_stock',2147483648],['quantity_in_stock',true],['quantity_in_stock',' '],
    ['threshold',-1],['threshold',2.5],['threshold',2147483648],
    ['authors',' , '],['authors','x'.repeat(121)],['authors',['Name']],['authors','Name, name']
  ];
  for(const [field,value] of invalidBooks) await check(a.req('/api/admin/books','POST',{...b,[field]:value}),400,'Add book rejects '+field+' '+JSON.stringify(value).slice(0,34),field);
  await check(c.req('/api/admin/books','POST',{}),403,'Invalid non-admin write still forbidden');
  await check(a.req('/api/admin/books','POST',b),201,'Valid book accepted after failures');
  await check(a.req('/api/admin/books','POST',b),400,'Duplicate ISBN rejected');
  for(const [field,value] of invalidBooks.filter(x=>x[0]!=='isbn')) await check(a.req('/api/admin/books/'+b.isbn,'PUT',{...b,[field]:value}),400,'Edit book rejects '+field+' '+JSON.stringify(value).slice(0,34),field);
  let [book]=await (await a.req('/api/books?isbn='+b.isbn)).data;
  assert.equal(book.title,b.title);assert.equal(book.publication_year,b.publication_year);assert.equal(Number(book.price),b.price);assert.equal(book.quantity_in_stock,b.quantity_in_stock);assert.equal(book.threshold,b.threshold);assert.equal(book.authors,b.authors);pass('Invalid updates leave book unchanged');
  await check(a.req('/api/admin/books/'+b.isbn,'PUT',{...b,publication_year:2100,price:0.01,quantity_in_stock:0,threshold:0}),200,'Valid boundary values accepted');
  const user={username:'validation_demo',password:'test123',first_name:'Test',last_name:'User',email:'validation_demo@example.test',phone:'+20-1234567890',shipping_address:'Test address'};
  const invalidUser=[['username','bad username'],['username','x'.repeat(51)],['password','short'],['password','x'.repeat(129)],['first_name',''],['last_name','x'.repeat(61)],['email','not-email'],['email','x'.repeat(121)+'@a.co'],['phone','abc'],['phone','123'],['phone','1'.repeat(16)],['shipping_address','x'.repeat(256)]];
  for(const [f,v] of invalidUser) await check(guest.req('/api/signup','POST',{...user,[f]:v}),400,'Signup rejects '+f+' '+JSON.stringify(v).slice(0,20),f);
  await check(guest.req('/api/signup','POST',user),201,'Valid registration');
  await check(new Client().req('/api/signup','POST',user),400,'Duplicate account rejected');
  for(const [f,v] of invalidUser.filter(x=>!['username','password'].includes(x[0]))) await check(guest.req('/api/profile','PUT',{...user,[f]:v}),400,'Profile rejects '+f+' '+JSON.stringify(v).slice(0,20),f);
  await check(guest.req('/api/profile','PUT',{...user,email:'marc@bookshop.com'}),400,'Profile duplicate email rejected');
  await check(guest.req('/api/profile/password','PUT',{newPassword:'short',confirmPassword:'short'}),400,'Short new password','newPassword');
  await check(guest.req('/api/profile/password','PUT',{newPassword:'newpass123',confirmPassword:'different'}),400,'Mismatched password confirmation','confirmPassword');
  const pub={name:'Validation Publisher',address:'Test address',phone:'+20-1234567890'};
  for(const [f,v] of [['name',''],['name','x'.repeat(151)],['address','x'.repeat(256)],['phone','abc'],['phone','123']]) await check(a.req('/api/admin/publishers','POST',{...pub,[f]:v}),400,'Publisher rejects '+f+' '+JSON.stringify(v).slice(0,20),f);
  await check(a.req('/api/admin/publishers','POST',pub),201,'Valid publisher accepted');
  await check(a.req('/api/admin/publishers','POST',pub),400,'Duplicate publisher rejected');
  for(const q of ['field=wrong&query=a','field=year&query=24000','field=year&query=2e3','field=price&query=-1','field=price&query=0.001','field=price&query=NaN','category=Other','query=a&query=b','query='+encodeURIComponent('a'.repeat(201))]) await check(a.req('/api/books?'+q),400,'Reject malformed search '+q.slice(0,45));
  await check(a.req('/api/books?field=price&query=0'),200,'Zero maximum price valid search');
  for(const qty of [0,-1,1.5,true,[],2147483648,' ',9999]) await check(c.req('/api/cart','POST',{isbn:'978-0133970777',quantity:qty}),400,'Reject cart quantity '+JSON.stringify(qty));
  await check(c.req('/api/cart','POST',{isbn:'bad',quantity:1}),400,'Reject malformed cart ISBN','isbn');
  await check(c.req('/api/cart','POST',{isbn:'978-0000000998',quantity:1}),404,'Reject missing cart book');
  await check(c.req('/api/cart','POST',{isbn:'978-0133970777',quantity:1}),200,'Valid cart item');
  for(const [body,field] of [[{cardNumber:'1111111111111111',expiryDate:'08/29'},'cardNumber'],[{cardNumber:'bad',expiryDate:'08/29'},'cardNumber'],[{cardNumber:'4532015112830366',expiryDate:'13/29'},'expiryDate'],[{cardNumber:'4532015112830366',expiryDate:'01/20'},'expiryDate'],[{cardNumber:'4532015112830366',expiryDate:1234},'expiryDate']]) await check(c.req('/api/checkout','POST',body),400,'Reject payment '+JSON.stringify(body),field);
  assert.equal((await c.req('/api/cart')).data.count,1);pass('Invalid payments preserve cart');
  await check(c.req('/api/cart/notisbn','DELETE'),400,'Reject malformed cart removal');
  await check(c.req('/api/cart/978-0133970777','DELETE'),200,'Valid cart removal');
  await check(c.req('/api/checkout','POST',{cardNumber:'4532015112830366',expiryDate:'08/29'}),400,'Reject checkout with empty cart');
  for(const q of ['startDate=2026-02-30&endDate=2026-12-30','startDate=2026-12-30&endDate=2026-01-01','startDate=&endDate=2026-12-30','startDate=0000-01-01&endDate=2026-12-30']) await check(a.req('/api/admin/reports/sales-period?'+q),400,'Reject report date '+q);
  await check(a.req('/api/admin/reports/top-books?category=Invalid'),400,'Reject invalid report category','category');
  await check(a.req('/api/admin/reports/book-orders-count?isbn=bad'),400,'Reject invalid report ISBN','isbn');
  await check(a.req('/api/admin/publisher-orders/abc/confirm','PUT'),400,'Reject malformed publisher order ID');
  await check(a.req('/api/admin/publisher-orders/2147483648/confirm','PUT'),400,'Reject out-of-range publisher order ID');
  const bad=await fetch(BASE+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'});
  assert.equal(bad.status,400);assert.equal((await bad.json()).error,'Invalid JSON request.');pass('Malformed JSON returns readable error');
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    for(const [sql,pattern,label] of [
      ["UPDATE BOOK SET isbn='bad' WHERE isbn='978-0133970777'",/chk_book_isbn_format/,'SQL rejects malformed ISBN'],
      ["UPDATE USER SET email='bad' WHERE id=2",/chk_user_email/,'SQL rejects malformed email'],
      ["UPDATE USER SET phone='abcd' WHERE id=2",/chk_user_phone/,'SQL rejects malformed customer phone'],
      ["UPDATE USER SET username='bad user' WHERE id=2",/chk_user_username/,'SQL rejects malformed username'],
      ["UPDATE PUBLISHER SET phone='123' WHERE id=1",/chk_publisher_phone/,'SQL rejects malformed publisher phone'],
      ["UPDATE BOOK SET quantity_in_stock=-1 WHERE isbn='978-0133970777'",/negative|chk_book_valid/,'SQL still rejects negative stock'],
      ["UPDATE BOOK SET publication_year=24000 WHERE isbn='978-0133970777'",/chk_book_valid/,'SQL rejects invalid year']
    ]){await assert.rejects(conn.query(sql),pattern);pass(label);}
  } finally { await conn.rollback();conn.release(); }
  console.log('All '+n+' validation checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>pool.end());
