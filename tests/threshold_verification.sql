-- Non-destructive stock threshold checks on a disposable fresh database.
USE bookshop_db;
START TRANSACTION;
SET @book=_utf8mb4'978-0133970777' COLLATE utf8mb4_general_ci;
SET @before=(SELECT COUNT(*) FROM BOOK_ORDER WHERE book_isbn=@book);
UPDATE BOOK SET threshold=16 WHERE isbn=@book;
SELECT 'Threshold-only edit creates no order' AS test,
       (SELECT COUNT(*) FROM BOOK_ORDER WHERE book_isbn=@book)=@before AS passed;
UPDATE BOOK SET threshold=5,quantity_in_stock=5 WHERE isbn=@book;
SELECT 'Stock equal to threshold creates no order' AS test,
       (SELECT COUNT(*) FROM BOOK_ORDER WHERE book_isbn=@book)=@before AS passed;
UPDATE BOOK SET quantity_in_stock=4 WHERE isbn=@book;
SELECT 'Stock below threshold creates one order' AS test,
       (SELECT COUNT(*) FROM BOOK_ORDER WHERE book_isbn=@book)=@before+1 AS passed;
SELECT 'Fixed replenishment is 20' AS test,
       (SELECT quantity FROM BOOK_ORDER WHERE book_isbn=@book ORDER BY id DESC LIMIT 1)=20 AS passed;
UPDATE BOOK SET quantity_in_stock=3 WHERE isbn=@book;
SELECT 'Further decrease below threshold creates no duplicate' AS test,
       (SELECT COUNT(*) FROM BOOK_ORDER WHERE book_isbn=@book)=@before+1 AS passed;
ROLLBACK;
