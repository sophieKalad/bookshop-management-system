-- Run in the SAME session immediately after a fresh seed import.
-- Optional: SET timestamp = UNIX_TIMESTAMP('2027-01-15 12:00:00'); BEFORE importing
-- the seed (fresh disposable database) to simulate an import at the demo date.
-- Date stability: expected 1 (20 recent copies and total $1,379).
USE bookshop_db;
SELECT CURDATE() AS simulated_import_date,
       COALESCE(SUM(oi.quantity), 0) AS books_sold,
       COALESCE(SUM(oi.quantity * oi.price_at_purchase), 0) AS sales,
       (COALESCE(SUM(oi.quantity), 0) = 20
        AND COALESCE(SUM(oi.quantity * oi.price_at_purchase), 0) = 1379.00) AS passed
FROM CUSTOMER_ORDER co
JOIN ORDER_ITEM oi ON co.id = oi.order_id
WHERE co.status = 'Completed' AND DATE(co.order_date)
BETWEEN DATE_SUB(CURDATE(), INTERVAL 90 DAY) AND CURDATE();
