-- ============================================================================
-- Fall 2026 Verification & Report Queries (Run in phpMyAdmin -> SQL tab)
-- ============================================================================
USE bookshop_db;

-- 0. Verify all CUSTOMER_ORDER totals equal SUM(ORDER_ITEM) (Expected: 0 mismatched rows)
SELECT co.id, co.total_price, COALESCE(SUM(oi.quantity * oi.price_at_purchase), 0) AS computed_total
FROM CUSTOMER_ORDER co
LEFT JOIN ORDER_ITEM oi ON co.id = oi.order_id
WHERE co.status IN ('Completed', 'Cancelled')
GROUP BY co.id, co.total_price
HAVING ABS(co.total_price - computed_total) > 0.001;

-- 1. Report 6a: Total Sales Within a Specific Time Period
CALL sp_report_sales_period(DATE_SUB(CURDATE(), INTERVAL 90 DAY), CURDATE());

-- 2. Report 6b: Top 5 Customers (Last 3 Months)
SELECT
    u.id AS user_id,
    u.username,
    CONCAT(u.first_name, ' ', u.last_name) AS customer_name,
    u.email,
    SUM(co.total_price) AS total_spent
FROM USER u
JOIN CUSTOMER_ORDER co ON u.id = co.user_id
WHERE co.status = 'Completed'
  AND co.order_date >= DATE_SUB(NOW(), INTERVAL 3 MONTH)
GROUP BY u.id, u.username, u.first_name, u.last_name, u.email
ORDER BY total_spent DESC
LIMIT 5;

-- 3. Report 6c: Top 3 Selling Books in a Specific Category
CALL sp_report_top3_books_by_category('Science');

-- 4. Report 6d: Total Number of Times a Specific Book Has Been Ordered
SELECT
    b.isbn,
    b.title,
    fn_book_replenishment_count(b.isbn) AS times_ordered,
    COALESCE(SUM(bo.quantity), 0) AS total_units_ordered
FROM BOOK b
LEFT OUTER JOIN BOOK_ORDER bo ON b.isbn = bo.book_isbn
WHERE b.isbn = '978-0133970777'
GROUP BY b.isbn, b.title;

-- 5. Report 6e: Pending (Unconfirmed) Publisher Orders (uses historical bo.publisher_id)
SELECT
    bo.id AS order_id,
    bo.book_isbn,
    b.title,
    p.name AS publisher_name,
    bo.quantity AS ordered_quantity,
    bo.order_date
FROM BOOK_ORDER bo
JOIN BOOK b ON bo.book_isbn = b.isbn
JOIN PUBLISHER p ON bo.publisher_id = p.id
WHERE bo.status = 'Pending'
ORDER BY bo.order_date DESC;

-- 6. Trigger Tests (Uncomment to execute individually):
-- (a) Negative stock rejection:
-- UPDATE BOOK SET quantity_in_stock = -3 WHERE isbn = '978-0133970777';

-- (b) Threshold boundary test (stock=15, threshold=5 -> setting stock=5 does NOT fire; setting stock=4 DOES fire qty=20):
-- UPDATE BOOK SET quantity_in_stock = 5 WHERE isbn = '978-0133970777';
-- UPDATE BOOK SET quantity_in_stock = 4 WHERE isbn = '978-0133970777';
-- SELECT * FROM BOOK_ORDER WHERE book_isbn = '978-0133970777';

-- (c) Confirm publisher order + duplicate/revert guard:
-- CALL sp_confirm_publisher_order(3);
-- CALL sp_confirm_publisher_order(3); -- Expected: Error (already confirmed)
-- UPDATE BOOK_ORDER SET status = 'Pending' WHERE id = 3; -- Expected: Error (cannot revert)

-- V6 integrity examples (uncomment one at a time; each must fail):
-- UPDATE CUSTOMER_ORDER SET total_price = 1 WHERE id = 1;
-- DELETE FROM ORDER_ITEM WHERE order_id = 1;
-- UPDATE BOOK_ORDER SET quantity = 999 WHERE id = 3;
-- UPDATE BOOK SET primary_author = '' WHERE isbn = '978-0133970777';
