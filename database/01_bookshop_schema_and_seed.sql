-- ============================================================================
-- BOOKSHOP Online Bookstore Order Processing System — Fall 2026 (v7.2)
-- Alexandria University | CSE376 Database Systems | Prof. Dr. Yousry Taha
-- Compatible with XAMPP MariaDB 10.4+ and MySQL 8.0+
-- ============================================================================

DROP DATABASE IF EXISTS bookshop_db;
CREATE DATABASE bookshop_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_general_ci;

USE bookshop_db;

-- ----------------------------------------------------------------------------
-- 1. TABLES & INTEGRITY CONSTRAINTS (9 Normalized InnoDB Tables)
-- ----------------------------------------------------------------------------

CREATE TABLE PUBLISHER (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    address VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    CONSTRAINT chk_publisher_nonempty CHECK (
        TRIM(name) <> '' AND TRIM(address) <> '' AND TRIM(phone) <> ''
    ),
    CONSTRAINT chk_publisher_phone CHECK (phone REGEXP '^[+]?[0-9() .-]+$' AND phone REGEXP '^([^0-9]*[0-9]){7,15}[^0-9]*$')
) ENGINE=InnoDB;

CREATE TABLE BOOK (
    isbn VARCHAR(20) PRIMARY KEY,
    publisher_id INT NOT NULL,
    title VARCHAR(200) NOT NULL,
    primary_author VARCHAR(120) NOT NULL,
    publication_year INT NOT NULL,
    price DECIMAL(10, 2) NOT NULL,
    category ENUM('Science', 'Art', 'Religion', 'History', 'Geography') NOT NULL,
    quantity_in_stock INT NOT NULL DEFAULT 0,
    threshold INT NOT NULL DEFAULT 5,
    CONSTRAINT chk_book_valid CHECK (
        TRIM(isbn) <> '' AND TRIM(title) <> '' AND TRIM(primary_author) <> ''
        AND publication_year BETWEEN 1450 AND 2100
        AND price > 0
        AND quantity_in_stock >= 0
        AND threshold >= 0
    ),
    CONSTRAINT chk_book_isbn_format CHECK (
        isbn REGEXP '^[0-9]+(-[0-9]+)*(-?[Xx])?$'
        AND (REPLACE(isbn, '-', '') REGEXP '^[0-9]{9}[0-9Xx]$'
          OR REPLACE(isbn, '-', '') REGEXP '^(978|979)[0-9]{10}$')
    ),
    CONSTRAINT fk_book_publisher
        FOREIGN KEY (publisher_id) REFERENCES PUBLISHER(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Stores additional authors only; BOOK.primary_author ensures at least one author.
CREATE TABLE BOOK_AUTHOR (
    book_isbn VARCHAR(20) NOT NULL,
    author_name VARCHAR(120) NOT NULL,
    PRIMARY KEY (book_isbn, author_name),
    CONSTRAINT chk_author_nonempty CHECK (TRIM(author_name) <> ''),
    CONSTRAINT fk_book_author_book
        FOREIGN KEY (book_isbn) REFERENCES BOOK(isbn)
        ON UPDATE CASCADE
        ON DELETE CASCADE
) ENGINE=InnoDB;

-- Stores publisher_id at order creation time to preserve historical publisher info
CREATE TABLE BOOK_ORDER (
    id INT AUTO_INCREMENT PRIMARY KEY,
    book_isbn VARCHAR(20) NOT NULL,
    publisher_id INT NOT NULL,
    quantity INT NOT NULL,
    order_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status ENUM('Pending', 'Confirmed') NOT NULL DEFAULT 'Pending',
    CONSTRAINT chk_book_order_qty CHECK (quantity = 20),
    CONSTRAINT fk_book_order_book
        FOREIGN KEY (book_isbn) REFERENCES BOOK(isbn)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_book_order_publisher
        FOREIGN KEY (publisher_id) REFERENCES PUBLISHER(id)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE USER (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    first_name VARCHAR(60) NOT NULL,
    last_name VARCHAR(60) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    phone VARCHAR(30) NOT NULL,
    shipping_address VARCHAR(255) NOT NULL,
    role ENUM('Admin', 'Customer') NOT NULL DEFAULT 'Customer',
    CONSTRAINT chk_user_nonempty CHECK (
        TRIM(username) <> '' AND TRIM(password) <> ''
        AND TRIM(first_name) <> '' AND TRIM(last_name) <> ''
        AND TRIM(email) <> '' AND TRIM(phone) <> ''
        AND TRIM(shipping_address) <> ''
    ),
    CONSTRAINT chk_user_email CHECK (email REGEXP '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
    CONSTRAINT chk_user_phone CHECK (phone REGEXP '^[+]?[0-9() .-]+$' AND phone REGEXP '^([^0-9]*[0-9]){7,15}[^0-9]*$'),
    CONSTRAINT chk_user_username CHECK (username REGEXP '^[A-Za-z0-9_.-]+$')
) ENGINE=InnoDB;

CREATE TABLE SHOPPING_CART (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_cart_user
        FOREIGN KEY (user_id) REFERENCES USER(id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE CART_ITEM (
    cart_id INT NOT NULL,
    book_isbn VARCHAR(20) NOT NULL,
    quantity INT NOT NULL,
    added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (cart_id, book_isbn),
    CONSTRAINT chk_cart_item_qty CHECK (quantity > 0),
    CONSTRAINT fk_cart_item_cart
        FOREIGN KEY (cart_id) REFERENCES SHOPPING_CART(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE,
    CONSTRAINT fk_cart_item_book
        FOREIGN KEY (book_isbn) REFERENCES BOOK(isbn)
        ON UPDATE CASCADE
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE CUSTOMER_ORDER (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    order_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    total_price DECIMAL(10, 2) NOT NULL,
    status ENUM('Pending', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Pending',
    cc_last4 CHAR(4) NOT NULL,
    cc_expiry VARCHAR(7) NOT NULL,
    CONSTRAINT chk_cust_order_total CHECK (total_price >= 0),
    CONSTRAINT chk_cust_order_card CHECK (
        cc_last4 REGEXP '^[0-9]{4}$' AND cc_expiry REGEXP '^(0[1-9]|1[0-2])/[0-9]{2}$'
    ),
    CONSTRAINT fk_cust_order_user
        FOREIGN KEY (user_id) REFERENCES USER(id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE ORDER_ITEM (
    order_id INT NOT NULL,
    book_isbn VARCHAR(20) NOT NULL,
    quantity INT NOT NULL,
    price_at_purchase DECIMAL(10, 2) NOT NULL,
    PRIMARY KEY (order_id, book_isbn),
    CONSTRAINT chk_order_item_valid CHECK (quantity > 0 AND price_at_purchase > 0),
    CONSTRAINT fk_order_item_order
        FOREIGN KEY (order_id) REFERENCES CUSTOMER_ORDER(id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_order_item_book
        FOREIGN KEY (book_isbn) REFERENCES BOOK(isbn)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 2. VIEW (Unified Catalog Search)
-- ----------------------------------------------------------------------------

CREATE VIEW book_catalog_view AS
SELECT
    b.isbn,
    b.title,
    b.publication_year,
    b.price,
    b.category,
    b.quantity_in_stock,
    b.threshold,
    CASE WHEN b.quantity_in_stock > 0 THEN 'Available' ELSE 'Out of Stock' END AS availability,
    p.id AS publisher_id,
    p.name AS publisher_name,
    p.address AS publisher_address,
    p.phone AS publisher_phone,
    CONCAT_WS(', ', b.primary_author, GROUP_CONCAT(ba.author_name ORDER BY ba.author_name SEPARATOR ', ')) AS authors
FROM BOOK b
JOIN PUBLISHER p ON b.publisher_id = p.id
LEFT OUTER JOIN BOOK_AUTHOR ba ON b.isbn = ba.book_isbn
GROUP BY
    b.isbn, b.title, b.primary_author, b.publication_year, b.price, b.category,
    b.quantity_in_stock, b.threshold, p.id, p.name, p.address, p.phone;

-- ----------------------------------------------------------------------------
-- 3. TRIGGERS
-- ----------------------------------------------------------------------------

DELIMITER $$

-- Trigger 1: Prevent negative stock quantity (BEFORE UPDATE on BOOK)
CREATE TRIGGER trg_book_before_update_prevent_negative
BEFORE UPDATE ON BOOK
FOR EACH ROW
BEGIN
    IF NEW.quantity_in_stock < 0 THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Error: Book quantity in stock cannot be negative.';
    END IF;
    IF NOT (NEW.primary_author <=> OLD.primary_author)
       AND EXISTS (SELECT 1 FROM BOOK_AUTHOR WHERE book_isbn = OLD.isbn AND author_name = NEW.primary_author) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Primary author duplicates an additional author.';
    END IF;
END$$

-- Trigger 2: Auto-place fixed replenishment order (20 copies) when stock crosses below threshold
-- Boundary rule: fires only on a stock decrease crossing the resulting minimum threshold (old stock >= NEW.threshold > new stock).
-- Records NEW.publisher_id to preserve historical publisher even if book's publisher changes later.
CREATE TRIGGER trg_book_after_update_auto_replenish
AFTER UPDATE ON BOOK
FOR EACH ROW
BEGIN
    IF NEW.quantity_in_stock < OLD.quantity_in_stock
       AND OLD.quantity_in_stock >= NEW.threshold
       AND NEW.quantity_in_stock < NEW.threshold THEN
        INSERT INTO BOOK_ORDER (book_isbn, publisher_id, quantity, order_date, status)
        VALUES (NEW.isbn, NEW.publisher_id, 20, NOW(), 'Pending');
    END IF;
END$$

-- Trigger 3: Guard against duplicate confirmation or reverting Confirmed -> Pending
CREATE TRIGGER trg_book_order_before_update_guard
BEFORE UPDATE ON BOOK_ORDER
FOR EACH ROW
BEGIN
    IF OLD.status = 'Confirmed' THEN
        SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Error: Confirmed publisher orders cannot be modified or reverted.';
    END IF;
    IF NOT (NEW.id <=> OLD.id) OR NOT (NEW.book_isbn <=> OLD.book_isbn)
       OR NOT (NEW.publisher_id <=> OLD.publisher_id) OR NOT (NEW.quantity <=> OLD.quantity)
       OR NOT (NEW.order_date <=> OLD.order_date) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Publisher order details cannot be modified.';
    END IF;
END$$

-- Trigger 4: Automatically add ordered quantity to BOOK.quantity_in_stock upon confirmation
-- Safe from trigger recursion: increasing stock never satisfies (OLD >= threshold AND NEW < threshold).
CREATE TRIGGER trg_book_order_after_update_confirm
AFTER UPDATE ON BOOK_ORDER
FOR EACH ROW
BEGIN
    IF OLD.status = 'Pending' AND NEW.status = 'Confirmed' THEN
        UPDATE BOOK
        SET quantity_in_stock = quantity_in_stock + NEW.quantity
        WHERE isbn = NEW.book_isbn;
    END IF;
END$$

-- ----------------------------------------------------------------------------
-- 4. STORED FUNCTION & STORED PROCEDURES
-- ----------------------------------------------------------------------------

CREATE FUNCTION fn_book_replenishment_count(p_isbn VARCHAR(20))
RETURNS INT
NOT DETERMINISTIC
READS SQL DATA
BEGIN
    DECLARE v_count INT DEFAULT 0;
    SELECT COUNT(*) INTO v_count
    FROM BOOK_ORDER
    WHERE book_isbn = p_isbn;
    RETURN v_count;
END$$

CREATE PROCEDURE sp_confirm_publisher_order(IN p_order_id INT)
BEGIN
    DECLARE v_status VARCHAR(20);
    SELECT status INTO v_status FROM BOOK_ORDER WHERE id = p_order_id;
    IF v_status IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Publisher order not found.';
    ELSEIF v_status = 'Confirmed' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Publisher order is already confirmed.';
    ELSE
        UPDATE BOOK_ORDER SET status = 'Confirmed' WHERE id = p_order_id;
    END IF;
END$$

CREATE PROCEDURE sp_report_sales_period(IN p_start_date DATE, IN p_end_date DATE)
BEGIN
    SELECT
        COALESCE(SUM(oi.quantity), 0) AS total_books_sold,
        COALESCE(SUM(oi.quantity * oi.price_at_purchase), 0.00) AS total_sales_price
    FROM CUSTOMER_ORDER co
    JOIN ORDER_ITEM oi ON co.id = oi.order_id
    WHERE co.status = 'Completed'
      AND DATE(co.order_date) BETWEEN p_start_date AND p_end_date;
END$$

CREATE PROCEDURE sp_report_top3_books_by_category(IN p_category VARCHAR(30))
BEGIN
    SELECT
        b.isbn,
        b.title,
        b.category,
        SUM(oi.quantity) AS total_copies_sold
    FROM BOOK b
    JOIN ORDER_ITEM oi ON b.isbn = oi.book_isbn
    JOIN CUSTOMER_ORDER co ON oi.order_id = co.id
    WHERE co.status = 'Completed'
      AND b.category = p_category
    GROUP BY b.isbn, b.title, b.category
    ORDER BY total_copies_sold DESC
    LIMIT 3;
END$$

DELIMITER ;

-- ----------------------------------------------------------------------------
-- 5. SAMPLE DATA (Passwords hashed with scrypt; Order totals verified)
-- ----------------------------------------------------------------------------

INSERT INTO PUBLISHER (name, address, phone) VALUES
('Pearson Education', '221 River St, Hoboken, NJ', '+1-800-848-9500'),
('McGraw-Hill', '1325 Avenue of the Americas, NY', '+1-800-338-3987'),
('Oxford University Press', 'Great Clarendon St, Oxford, UK', '+44-1865-556767'),
('Dar Al-Shorouk', '8 Sibawayh Al-Masry St, Cairo, Egypt', '+20-2-2402-3399'),
('National Geographic Press', '1145 17th St NW, Washington, DC', '+1-800-647-5463');

INSERT INTO BOOK (isbn, primary_author, publisher_id, title, publication_year, price, category, quantity_in_stock, threshold) VALUES
('978-0133970777', 'Ramez Elmasri', 1, 'Fundamentals of Database Systems', 2016, 85.00, 'Science', 15, 5),
('978-0073523323', 'Abraham Silberschatz', 2, 'Database System Concepts', 2019, 92.50, 'Science', 12, 5),
('978-0262033848', 'Thomas Cormen', 1, 'Introduction to Algorithms', 2022, 110.00, 'Science', 8, 6),
('978-0199535941', 'Sean Johnston', 3, 'A Brief History of Science', 2018, 45.00, 'Science', 18, 5),
('978-0714832470', 'E. H. Gombrich', 3, 'The Story of Art', 2015, 55.00, 'Art', 10, 4),
('978-0192804488', 'Kenneth Frampton', 3, 'Modern Architecture and Design', 2020, 62.00, 'Art', 7, 5),
('978-9770912345', 'Nadia El-Kholy', 4, 'Islamic Art and Calligraphy', 2017, 40.00, 'Art', 14, 5),
('978-0195174311', 'Willard Oxtoby', 3, 'World Religions: An Introduction', 2019, 48.00, 'Religion', 16, 5),
('978-9770923456', 'Tarek Mansour', 4, 'Comparative Theology Basics', 2021, 35.00, 'Religion', 11, 4),
('978-0195307238', 'Ian Shaw', 3, 'Ancient Egypt: A Very Short History', 2016, 38.50, 'History', 20, 6),
('978-9770934567', 'Mina Nabil', 4, 'Alexandria Through the Ages', 2020, 42.00, 'History', 9, 5),
('978-1426213540', 'National Geographic Society', 5, 'Atlas of World Geography', 2021, 75.00, 'Geography', 13, 5),
('978-1426220111', 'Hassan El-Sayed', 5, 'Physical Geography of the Nile Basin', 2023, 58.00, 'Geography', 6, 5);

INSERT INTO BOOK_AUTHOR (book_isbn, author_name) VALUES
('978-0133970777', 'Shamkant Navathe'),
('978-0073523323', 'Henry Korth'),
('978-0262033848', 'Charles Leiserson');

-- Demo accounts (passwords hashed with scrypt):
-- Admin:    admin / admin123
-- Customer: marc / marc123, sara / sara123, omar / omar123, youssef / youssef123, nadia / nadia123, karim / karim123
INSERT INTO USER (username, password, first_name, last_name, email, phone, shipping_address, role) VALUES
('admin', 'scrypt$a1b2c3d4e5f60718293a4b5c6d7e8f90$7c43f80888aec4f243a0260d244acb67ec6cf57fbd24d638206bd49f858714c66d1f344dfc0fd966549384e2021176646919ef63add209a8201a7ee09fab58f1', 'System', 'Admin', 'admin@bookshop.com', '01000000001', 'Faculty of Engineering, Alexandria', 'Admin'),
('marc', 'scrypt$b2c3d4e5f60718293a4b5c6d7e8f90a1$ee7f0e71c08316b5d01e082eef2f98c409ac83f56c19920e23c034d87eab2a652c3a7dada6a8a88b5f13340956bb2caea738decf555a334df4f4986ee741054a', 'Marc', 'Nabil', 'marc@bookshop.com', '01223344551', 'Sidi Gaber, Alexandria', 'Customer'),
('sara', 'scrypt$c3d4e5f60718293a4b5c6d7e8f90a1b2$c200dbfa4b8f00d8e323db74c288bdbf74d84ba8df13b2edaaa8b9a595e49372caa34985cff866b49f63225d388bdd51d98100d146f61e0ccd765453804f92ff', 'Sara', 'Ahmed', 'sara@bookshop.com', '01223344552', 'Smouha, Alexandria', 'Customer'),
('omar', 'scrypt$d4e5f60718293a4b5c6d7e8f90a1b2c3$853f0332dcbf7e0e8fbc57362c90a2e4861cd9622cdc8c02770685d724a6e0c2e39578fffa613a18bc0539d028a496dfa20a6d03ce00160d545a2150153303e2', 'Omar', 'Khaled', 'omar@bookshop.com', '01223344553', 'Kafr Abdo, Alexandria', 'Customer'),
('youssef', 'scrypt$e5f60718293a4b5c6d7e8f90a1b2c3d4$04bdd8b0cd63a2ab11a6dc0ad93c92627c969da28ea65f07ec43c3efd5006920eb02c4c0cf40063c617ec8f7036c27c8ddd4f8bbb245723ff14237d94425d06e', 'Youssef', 'Tarek', 'youssef@bookshop.com', '01223344554', 'Stanley, Alexandria', 'Customer'),
('nadia', 'scrypt$f60718293a4b5c6d7e8f90a1b2c3d4e5$e38a9133821bba366905441b076a9023b46c3c7bd791ba35fe8c257c65d0f62444730664f5845ed4012487884d4cd494a8158f7c4df1f44ec925860c86816dd5', 'Nadia', 'Hossam', 'nadia@bookshop.com', '01223344555', 'Roushdy, Alexandria', 'Customer'),
('karim', 'scrypt$0718293a4b5c6d7e8f90a1b2c3d4e5f6$12eff0b0e6fbedd4d2ad71483f0215fe230fa24aaad5ee8709e10a5c98ccb7c1abc616756e2f77356a7da53dfc6f61d47298f659a2748d28503198cd6b33dc17', 'Karim', 'Adel', 'karim@bookshop.com', '01223344556', 'Gleem, Alexandria', 'Customer');

INSERT INTO SHOPPING_CART (user_id) SELECT id FROM USER;

-- Sample Replenishment Orders (storing historical publisher_id)
INSERT INTO BOOK_ORDER (book_isbn, publisher_id, quantity, order_date, status) VALUES
('978-0133970777', 1, 20, DATE_SUB(NOW(), INTERVAL 45 DAY), 'Confirmed'),
('978-0133970777', 1, 20, DATE_SUB(NOW(), INTERVAL 15 DAY), 'Confirmed'),
('978-0262033848', 1, 20, DATE_SUB(NOW(), INTERVAL 5 DAY), 'Pending'),
('978-1426220111', 5, 20, DATE_SUB(NOW(), INTERVAL 2 DAY), 'Pending'),
('978-0714832470', 3, 20, DATE_SUB(NOW(), INTERVAL 20 DAY), 'Confirmed'),
('978-9770934567', 4, 20, DATE_SUB(NOW(), INTERVAL 1 DAY), 'Pending');

-- Sample Customer Orders (Every total_price verified to equal SUM(quantity * price_at_purchase))
INSERT INTO CUSTOMER_ORDER (user_id, order_date, total_price, status, cc_last4, cc_expiry) VALUES
(2, DATE_SUB(NOW(), INTERVAL 10 DAY), 280.00, 'Completed', '4242', '08/28'),
(3, DATE_SUB(NOW(), INTERVAL 20 DAY), 315.00, 'Completed', '1111', '11/27'),
(4, DATE_SUB(NOW(), INTERVAL 30 DAY), 220.00, 'Completed', '5555', '05/29'),
(5, DATE_SUB(NOW(), INTERVAL 15 DAY), 192.00, 'Completed', '8888', '09/28'),
(6, DATE_SUB(NOW(), INTERVAL 8 DAY), 165.00, 'Completed', '9999', '12/27'),
(7, DATE_SUB(NOW(), INTERVAL 40 DAY), 90.00, 'Completed', '3333', '03/28'),
(2, DATE_SUB(NOW(), INTERVAL 5 DAY), 117.00, 'Completed', '4242', '08/28'),
(3, DATE_SUB(NOW(), INTERVAL 200 DAY), 170.00, 'Completed', '1111', '11/27');

INSERT INTO ORDER_ITEM (order_id, book_isbn, quantity, price_at_purchase) VALUES
(1, '978-0133970777', 2, 85.00),
(1, '978-0262033848', 1, 110.00),
(2, '978-0073523323', 2, 92.50),
(2, '978-0714832470', 1, 55.00),
(2, '978-1426213540', 1, 75.00),
(3, '978-0262033848', 2, 110.00),
(4, '978-0133970777', 1, 85.00),
(4, '978-0192804488', 1, 62.00),
(4, '978-0199535941', 1, 45.00),
(5, '978-0714832470', 3, 55.00),
(6, '978-0195174311', 1, 48.00),
(6, '978-9770934567', 1, 42.00),
(7, '978-0195307238', 2, 38.50),
(7, '978-9770912345', 1, 40.00),
(8, '978-0133970777', 2, 85.00);

-- Additional historic sales give Religion, History and Geography at least three sold titles.
INSERT INTO BOOK (isbn, primary_author, publisher_id, title, publication_year, price, category, quantity_in_stock, threshold) VALUES
('978-9770945678', 'Hany Fawzy', 4, 'Foundations of Faith', 2018, 30.00, 'Religion', 12, 4),
('978-9770956789', 'Laila Mostafa', 4, 'Cairo Through the Centuries', 2019, 33.00, 'History', 12, 4),
('978-9770967890', 'Sherif Kamal', 4, 'Geography of the Mediterranean', 2022, 36.00, 'Geography', 12, 4);
INSERT INTO CUSTOMER_ORDER (user_id, order_date, total_price, status, cc_last4, cc_expiry) VALUES
(4, DATE_SUB(NOW(), INTERVAL 200 DAY), 192.00, 'Completed', '5555', '05/29');
SET @o = LAST_INSERT_ID();
INSERT INTO ORDER_ITEM (order_id, book_isbn, quantity, price_at_purchase) VALUES
(@o, '978-9770923456', 1, 35.00), (@o, '978-9770945678', 1, 30.00), (@o, '978-9770956789', 1, 33.00),
(@o, '978-9770967890', 1, 36.00), (@o, '978-1426220111', 1, 58.00);

-- Post-seed triggers: existing historical confirmed orders and totals are imported above.
DELIMITER $$

CREATE TRIGGER trg_book_order_before_insert
BEFORE INSERT ON BOOK_ORDER FOR EACH ROW
BEGIN
    IF NEW.status <> 'Pending' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New publisher orders must be Pending.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM BOOK WHERE isbn = NEW.book_isbn AND publisher_id = NEW.publisher_id) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Publisher does not match the book.';
    END IF;
END$$

CREATE TRIGGER trg_order_item_no_update
BEFORE UPDATE ON ORDER_ITEM FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Sold items cannot be modified.';
END$$

CREATE TRIGGER trg_customer_order_before_insert
BEFORE INSERT ON CUSTOMER_ORDER FOR EACH ROW
BEGIN
    IF NEW.status <> 'Pending' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New customer orders must be Pending.';
    END IF;
    SET NEW.total_price = 0;
END$$

-- A completed sale is immutable. Calculate the authoritative total at finalization.
CREATE TRIGGER trg_customer_order_before_update
BEFORE UPDATE ON CUSTOMER_ORDER FOR EACH ROW
BEGIN
    DECLARE v_count INT;
    DECLARE v_total DECIMAL(20,2);
    IF OLD.status <> 'Pending' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Finalized customer orders cannot be modified.';
    END IF;
    IF NOT (NEW.id <=> OLD.id) OR NOT (NEW.user_id <=> OLD.user_id)
       OR NOT (NEW.order_date <=> OLD.order_date)
       OR NOT (NEW.cc_last4 <=> OLD.cc_last4) OR NOT (NEW.cc_expiry <=> OLD.cc_expiry) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Customer order details cannot be modified.';
    END IF;
    IF NEW.total_price <> OLD.total_price THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Order total is calculated by the database.';
    END IF;
    IF NEW.status IN ('Completed', 'Cancelled') THEN
        SELECT COUNT(*), COALESCE(SUM(quantity * price_at_purchase), 0)
          INTO v_count, v_total FROM ORDER_ITEM WHERE order_id = OLD.id FOR UPDATE;
        IF NEW.status = 'Completed' AND v_count = 0 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A completed order must contain at least one item.';
        END IF;
        SET NEW.total_price = v_total;
    END IF;
END$$

CREATE TRIGGER trg_order_item_before_insert
BEFORE INSERT ON ORDER_ITEM FOR EACH ROW
BEGIN
    DECLARE v_status VARCHAR(20);
    SELECT status INTO v_status FROM CUSTOMER_ORDER WHERE id = NEW.order_id FOR UPDATE;
    IF v_status IS NULL OR v_status <> 'Pending' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Items can only be added to Pending customer orders.';
    END IF;
END$$

CREATE TRIGGER trg_order_item_before_delete
BEFORE DELETE ON ORDER_ITEM FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Recorded order items cannot be deleted.';
END$$

CREATE TRIGGER trg_customer_order_before_delete
BEFORE DELETE ON CUSTOMER_ORDER FOR EACH ROW
BEGIN
    IF OLD.status <> 'Pending' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Finalized customer orders cannot be deleted.';
    END IF;
END$$

CREATE TRIGGER trg_book_order_before_delete
BEFORE DELETE ON BOOK_ORDER FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Publisher order history cannot be deleted.';
END$$

CREATE TRIGGER trg_book_author_before_insert
BEFORE INSERT ON BOOK_AUTHOR FOR EACH ROW
BEGIN
    DECLARE v_primary VARCHAR(120);
    SELECT primary_author INTO v_primary FROM BOOK WHERE isbn = NEW.book_isbn FOR UPDATE;
    IF v_primary = NEW.author_name THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Additional author duplicates the primary author.';
    END IF;
END$$

CREATE TRIGGER trg_book_author_before_update
BEFORE UPDATE ON BOOK_AUTHOR FOR EACH ROW
BEGIN
    DECLARE v_primary VARCHAR(120);
    SELECT primary_author INTO v_primary FROM BOOK WHERE isbn = NEW.book_isbn FOR UPDATE;
    IF v_primary = NEW.author_name THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Additional author duplicates the primary author.';
    END IF;
END$$

-- A cart is not a stock reservation; later stock changes may make it temporarily stale.
-- Validate new or edited quantities. Checkout rechecks under an inventory lock.
CREATE TRIGGER trg_cart_item_before_insert
BEFORE INSERT ON CART_ITEM FOR EACH ROW
BEGIN
    IF NEW.quantity > (SELECT quantity_in_stock FROM BOOK WHERE isbn = NEW.book_isbn) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cart quantity exceeds current stock.';
    END IF;
END$$

CREATE TRIGGER trg_cart_item_before_update
BEFORE UPDATE ON CART_ITEM FOR EACH ROW
BEGIN
    IF NEW.quantity > (SELECT quantity_in_stock FROM BOOK WHERE isbn = NEW.book_isbn) THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cart quantity exceeds current stock.';
    END IF;
END$$

DELIMITER ;
