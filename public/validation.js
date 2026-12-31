/* Shared input rules: run in the browser for feedback and in Express for enforcement. */
(function (root, factory) {
  const rules = factory();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else root.BookshopValidation = rules;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const categories = ['Science', 'Art', 'Religion', 'History', 'Geography'];
  const fail = (field, error) => ({field, error});
  const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && [...v.trim()].length <= max && !/[\x00-\x1f\x7f]/.test(v);
  const integer = (v, min, max=2147483647) => (typeof v === 'number' || (typeof v === 'string' && /^-?\d+$/.test(v.trim()))) && Number.isSafeInteger(Number(v)) && Number(v)>=min && Number(v)<=max;
  const money = (v, min) => (typeof v === 'number' || (typeof v === 'string' && /^\d+(?:\.\d{1,2})?$/.test(v.trim()))) && Number.isFinite(Number(v)) && Number(v)>=min && Number(v)<=99999999.99 && Math.abs(Number(v)*100-Math.round(Number(v)*100))<0.00001;
  // Accept ISBN-10 or ISBN-13 syntax, optionally hyphenated. Demo identifiers
  // are retained as supplied; this is not a checksum or ISBN registry lookup.
  const isbn = v => text(v,20) && /^[0-9]+(?:-[0-9]+)*(?:-?[Xx])?$/.test(v.trim()) && (/^\d{9}[\dXx]$/.test(v.trim().replace(/-/g,'')) || /^(978|979)\d{10}$/.test(v.trim().replace(/-/g,'')));
  const email = v => text(v,120) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
  const phone = v => text(v,30) && /^\+?[0-9() .-]+$/.test(v.trim()) && /^\d{7,15}$/.test(v.replace(/\D/g,''));
  const username = v => text(v,50) && /^[A-Za-z0-9_.-]+$/.test(v.trim());
  const password = (v,min) => typeof v==='string' && v.trim().length>0 && v.length>=min && v.length<=128;
  const date = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '1000-01-01' && v <= '9999-12-31' && !Number.isNaN(Date.parse(v+'T00:00:00Z')) && new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const authorList = v => typeof v==='string' && v.length<=5000 ? v.split(',').map(a=>a.trim()).filter(Boolean) : [];
  const validAuthors = v => { const a=authorList(v); return a.length>0 && a.length<=40 && a.every(n=>text(n,120)); };
  const validCard = v => {
    if (typeof v!=='string') return false;
    const digits=v.replace(/[\s-]/g,'');
    if (!/^\d{16}$/.test(digits) || /^(\d)\1{15}$/.test(digits)) return false;
    return [...digits].reduce((sum,d,i)=>{const n=Number(d)*(i%2===0?2:1);return sum+(n>9?n-9:n);},0)%10===0;
  };
  function profile(b) {
    for (const [f,l,max] of [['first_name','First name',60],['last_name','Last name',60],['shipping_address','Shipping address',255]]) {
      if (!text(b[f],max)) return fail(f,l+' is required (maximum '+max+' characters).');
    }
    if (!email(b.email)) return fail('email','Enter a valid email address (maximum 120 characters).');
    if (!phone(b.phone)) return fail('phone','Enter a valid phone number with 7–15 digits (spaces, hyphens and + allowed).');
  }
  function book(b, edit) {
    if (!edit && !isbn(b.isbn)) return fail('isbn','Enter an ISBN-10 or ISBN-13 (digits, optional hyphens; X allowed at end of ISBN-10).');
    if (!text(b.title,200)) return fail('title','Book title is required (maximum 200 characters).');
    if (!integer(b.publisher_id,1)) return fail('publisher_id','Select a valid publisher.');
    if (!integer(b.publication_year,1450,2100)) return fail('publication_year','Publication year must be an integer between 1450 and 2100.');
    if (!money(b.price,0.01)) return fail('price','Price must be between 0.01 and 99,999,999.99 with at most two decimal places.');
    if (!categories.includes(b.category)) return fail('category','Select one of the five valid categories.');
    if (!integer(b.quantity_in_stock,0)) return fail('quantity_in_stock','Stock must be a non-negative integer (maximum 2,147,483,647).');
    if (!integer(b.threshold,0)) return fail('threshold','Threshold must be a non-negative integer (maximum 2,147,483,647).');
    if ((!edit || b.authors!==undefined) && !validAuthors(b.authors)) return fail('authors','Enter at least one author (up to 40 comma-separated names, 120 characters per name).');
    if (b.authors!==undefined) { const a=authorList(b.authors).map(n=>n.toLocaleLowerCase()); if (new Set(a).size!==a.length) return fail('authors','Do not enter the same author more than once.'); }
  }
  function validate(method,path,b={},q={}) {
    if (!b || typeof b!=='object' || Array.isArray(b)) return fail(null,'Request must contain a JSON object.');
    if (path==='/api/login' && method==='POST') {
      if (!username(b.username)) return fail('username','Enter a valid username (1–50 letters, numbers, dots, underscores or hyphens).');
      if (!password(b.password,1)) return fail('password','Enter your password (maximum 128 characters).');
    }
    if (path==='/api/signup' && method==='POST') {
      if (!username(b.username)) return fail('username','Username must contain 1–50 letters, numbers, dots, underscores or hyphens.');
      if (!password(b.password,6)) return fail('password','Password must be 6–128 characters long.');
      return profile(b);
    }
    if (path==='/api/profile' && method==='PUT') return profile(b);
    if (path==='/api/profile/password' && method==='PUT') {
      if (!password(b.newPassword,6)) return fail('newPassword','Password must be 6–128 characters long.');
      if (b.newPassword!==b.confirmPassword) return fail('confirmPassword','Passwords do not match.');
    }
    if (path==='/api/admin/publishers' && method==='POST') {
      if (!text(b.name,150)) return fail('name','Publisher name is required (maximum 150 characters).');
      if (!text(b.address,255)) return fail('address','Publisher address is required (maximum 255 characters).');
      if (!phone(b.phone)) return fail('phone','Enter a valid publisher phone number with 7–15 digits.');
    }
    if (path==='/api/admin/books' && method==='POST') return book(b,false);
    if (/^\/api\/admin\/books\/[^/]+$/.test(path) && method==='PUT') return book(b,true);
    if (path==='/api/books' && method==='GET') {
      for (const f of ['field','query','category','isbn','title','author','publisher']) {
        if (q[f]!==undefined && (typeof q[f]!=='string' || q[f].length>200 || /[\x00-\x1f\x7f]/.test(q[f]))) return fail(f,'Invalid search input (maximum 200 characters).');
      }
      if (q.field && !['all','title','isbn','author','publisher','category','year','price'].includes(q.field)) return fail('field','Select a valid search field.');
      if (q.category && !categories.includes(q.category.trim())) return fail('category','Select a valid category.');
      if (q.query!==undefined && q.query.trim()!=='') {
        if (q.field==='year' && !integer(q.query,1450,2100)) return fail('query','Enter a publication year between 1450 and 2100.');
        if (q.field==='price' && !money(q.query,0)) return fail('query','Enter a non-negative maximum price with at most two decimal places.');
      }
    }
    if (path==='/api/cart' && method==='POST') {
      if (!isbn(b.isbn)) return fail('isbn','Enter a valid ISBN format.');
      if (b.quantity!==undefined && !integer(b.quantity,1)) return fail('quantity','Quantity must be a positive integer.');
    }
    if (path==='/api/checkout' && method==='POST') {
      if (!validCard(b.cardNumber)) return fail('cardNumber','Invalid credit card number (must be a valid 16-digit Luhn card).');
      const m=typeof b.expiryDate==='string' && b.expiryDate.trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
      if (!m) return fail('expiryDate','Expiry date must be in MM/YY format (month 01–12).');
      const now=new Date();
      if (2000+Number(m[2])<now.getFullYear() || (2000+Number(m[2])===now.getFullYear() && Number(m[1])<now.getMonth()+1)) return fail('expiryDate','Credit card is expired.');
    }
    if (path==='/api/admin/reports/sales-period') {
      if (!date(q.startDate)) return fail('startDate','Choose a valid start date.');
      if (!date(q.endDate)) return fail('endDate','Choose a valid end date.');
      if (q.startDate>q.endDate) return fail('endDate','End date cannot be before start date.');
    }
    if (path==='/api/admin/reports/top-books' && !categories.includes(q.category)) return fail('category','Select a valid category.');
    if (path==='/api/admin/reports/book-orders-count' && !isbn(q.isbn)) return fail('isbn','Enter a valid ISBN-10 or ISBN-13 format.');
  }
  return {validate,isbn,integer,authorList};
});
