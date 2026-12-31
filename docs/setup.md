# BOOKSHOP — Online Bookstore Order Processing System (CSE376 Fall 2026)

Alexandria University | Faculty of Engineering | Computer & Communications Program  
**Course:** Database Systems (CSE376) — Fall 2026 | **Instructor:** Prof. Dr. Yousry Taha

## Team Members
- **Marc Nabil**  — Database Schema, `book_catalog_view`, Search API & Backend Integration
- **Sophie Joseph**  — Triggers, Stored Procedures, SQL Function & Admin Book/Publisher Management
- **Abram Ehab**  — Customer Module: Registration, Login, Profile, Shopping Cart, Concurrency-Safe Checkout & Past Orders
- **Antonios Abdelmasseih**  — All 5 Fall 2026 System Reports, Sample Data, ERD/Schema Diagrams & Project Documentation

## Setup & Execution (XAMPP + Node.js on Windows)
1. Start **Apache** and **MySQL** in **XAMPP Control Panel**.
2. Open `http://localhost/phpmyadmin` -> **Import** -> select `database/01_bookshop_schema_and_seed.sql` -> **Import / Go**.
3. Copy `.env.example` to `.env` (default XAMPP settings: `DB_USER=root`, `DB_PASSWORD=`, `DB_NAME=bookshop_db`). Set `DB_PORT` to the actual MySQL port in XAMPP (e.g. 3308 instead of 3306 if configured).
4. Open this folder in VS Code Terminal (or Command Prompt) and run:
   ```bash
   cmd /c npm ci
   cmd /c npm start
   ```
5. Open **http://localhost:3000** in your browser.

## Demo Credentials (scrypt hashes stored in MySQL)
- **Admin:** `admin` / `admin123`
- **Customer:** `marc` / `marc123` (other seeded customers: `sara`, `omar`, `youssef`, `nadia`, `karim` with `<name>123`)
- **Simulated Valid Luhn Test Card:** `4532015112830366` | Expiry: `08/29`

## Running Verification & Integration Tests
1. **SQL Verification:** Run `database/02_verification_and_reports.sql` in phpMyAdmin's SQL tab.
2. **Automated End-to-End API Tests** (requires server running on `http://localhost:3000` with freshly imported DB):
   ```bash
   cmd /c npm run test:integration
   ```

## Final version and verification

- Version 7.2.0 retains all five reports and search filters, replaces the conceptual ERD with Chen notation, and strengthens the nine-table database with 16 triggers. The schema now requires a primary author and stores any additional authors in BOOK_AUTHOR. The database calculates an immutable final order total at completion.
- Node.js 18+ is required (Node.js 22 or 24 recommended); run `npm ci` to install the locked dependency tree.
- The SQL import **drops and recreates bookshop_db**. Back up any existing data before importing. The supplied SQL is intended for a fresh demonstration database.
- Payments are simulated: use demo/test data only; do not enter a real card. No real payment gateway is contacted.
- For local execution, copy `.env.example` to `.env` and replace the example session secret with your own random value. Never publish `.env`.

### Reproducing the tests

Start the server on a freshly imported demonstration database, then run:

```bash
npm run test:integration
```

The suite modifies demo records. Stop the server, re-import the seed SQL and restart to repeat tests. On a fresh database, run the supplementary checks:

```bash
node tests/extra_api_test.js
```

The optional browser smoke test uses Python 3, Playwright, and a Chromium installation. It creates a demo account, submits a simulated payment, changes stock and confirms publisher orders. Use a disposable freshly seeded database only. Set `CHROMIUM_EXECUTABLE` to your installed browser path when necessary, then run:

```bash
python tests/browser_smoke.py
```


### V6 integrity and search verification

On a fresh seed with the server running, execute:

```bash
node tests/v6_integrity_test.js
```

The suite verifies all 16 triggers, nine seeded sales, card-format constraints, fixed publisher order quantity and immutable replenishment history, mandatory book authors, cart quantity checks, order finalization and history, both roles' numeric searches, and three sold titles in each category. The recorded run has 294 checks (12 core API, 23 supplementary API, 5 threshold, 47 integrity/search, 22 browser smoke, 2 date-stability, 153 input validation API/SQL, 22 browser validation checks and 8 lecture-mapping checks).

- BOOK.primary_author is a mandatory nonempty column; BOOK_AUTHOR contains additional authors only. The catalog combines both; the app edits authors in one transaction.
- Publisher orders are always 20 copies. A pending order may only be confirmed, not have its historical details changed or be deleted.
- Checkout creates a Pending order and inserts its items within a transaction. The database computes total price when the status changes to Completed, requires at least one line, and prevents edits or deletion of finalized orders. Order lines cannot be edited or deleted. Pending orders are not in order history or sales reports.
- Cart quantities are validated on writes, but a cart is not a stock reservation; the application locks stock and revalidates during checkout. The application validates card checksum and expiry, deducts stock and completes payment and order creation atomically.
- The included SVG and PNG diagrams distinguish the conceptual Chen ERD (six entities, M:N relationships, multivalued author) from the nine-table relational schema.
- This is a fresh-install schema, not a migration of earlier versions. Importing it deletes the existing demonstration database.

The two historical seed orders are dated 200 days before import. Sales Period defaults to the 90-day period ending today; dates remain editable. A fresh import therefore demonstrates a baseline of 20 books / $1,379 regardless of whether the demonstration takes place in December or January. The five reports retain their original calculation rules.

## V7 input validation and error feedback

The browser and Express server share `public/validation.js`, so malformed input is rejected before a database write, with field-specific messages. Invalid fields are highlighted, and error notifications remain visible in the viewport until dismissed or replaced by another notification.

- Books: ISBN-10/ISBN-13 pattern (optional hyphens), nonblank title/author, valid publisher/category, integer year 1450–2100, positive decimal price with up to two fractional digits, nonnegative integral stock and threshold, author length and duplicate checks. The demo ISBNs are preserved; ISBN format is validated, not checksum or registry assignment.
- Accounts: required username, name and address fields, database-compatible length limits, email syntax, phone syntax (7–15 digits), password length 6–128, matching confirmation; duplicate usernames and emails are rejected.
- Publishers: required name/address, phone syntax and uniqueness of name.
- Search and reports: permitted fields/categories, numeric year and price, date format and range order, ISBN format, malformed/repeated query parameter checks. Blank search retains browse-all behavior.
- Cart/payment: positive integral quantity, existing ISBN, stock ceiling, Luhn and expiry checks, no empty checkout.
- Database: existing 16 triggers and relational constraints remain; five additional CHECK constraints enforce basic ISBN, email, customer phone, publisher phone and username formats for direct SQL. Column lengths and CHECK constraints enforce storage limits. The SQL checks validate syntax, not actual email/phone ownership or assigned ISBN validity; application validates password and expiry details.

On a fresh disposable demo database, with the server running:

```bash
node tests/validation_test.js
```

After re-importing the seed (and restarting the app), optional browser validation:

```bash
python tests/browser_validation.py
```


## Final ERD and lecture mapping revision 7.2

The conceptual ERD now explicitly shows five total-participation connections with double lines and distinguishes the optional Pending order lines from the mandatory lines of a Completed order. The updated PNG, vector SVG and PDF are in `diagrams/` and the matching ERD is included in the Word and PDF reports. The cart and order line tables now use composite primary keys exactly as taught in slide 32 of lectures 06+07: (cart_id, book_isbn) and (order_id, book_isbn). The unnecessary line IDs were removed. The cart foreign keys cascade updates and deletions. Historical purchase lines instead retain restrictive deletion and protections to preserve accurate order history and reports. The author representation intentionally retains a mandatory primary author in BOOK and an additional-author relation with a composite key; this refinement of slide 34 guarantees the at-least-one-author requirement using immediate database constraints.

The ERD remains conceptual (M:N relationships with attributes); the relational schema diagram and report reflect the composite primary keys. To reproduce the 8 mapping checks after a fresh seed import:

```bash
node tests/mapping_test.js
```

