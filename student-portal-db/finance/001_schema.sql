BEGIN;
CREATE SCHEMA app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END $$;
CREATE TABLE app.semesters (
    semester_code varchar(10) PRIMARY KEY CHECK (semester_code ~ '^[0-9]{4}-[123]$'),
    semester_name varchar(100) NOT NULL CHECK (btrim(semester_name) <> ''),
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    CHECK (ends_on >= starts_on)
);
CREATE TABLE app.tuition_fees (
    tuition_id varchar(12) PRIMARY KEY CHECK (tuition_id ~ '^HP[0-9]{3,9}$'),
    student_id varchar(5) NOT NULL CHECK (student_id ~ '^SV[0-9]{3}$'),
    semester_code varchar(10) NOT NULL REFERENCES app.semesters(semester_code),
    fee_code varchar(30) NOT NULL CHECK (fee_code ~ '^[A-Z][A-Z0-9_]*$'),
    description varchar(200) NOT NULL CHECK (btrim(description) <> ''),
    amount_due numeric(14,0) NOT NULL CHECK (amount_due > 0),
    amount_paid numeric(14,0) NOT NULL DEFAULT 0,
    currency char(3) NOT NULL DEFAULT 'VND' CHECK (currency='VND'),
    due_date date NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tuition_paid_bounds CHECK (amount_paid >= 0 AND amount_paid <= amount_due),
    CONSTRAINT tuition_business_key UNIQUE (student_id,semester_code,fee_code)
);
-- UNIQUE index above also supports filtering by student_id (leftmost column).
CREATE INDEX tuition_semester_idx ON app.tuition_fees(semester_code);
CREATE TRIGGER tuition_updated BEFORE UPDATE ON app.tuition_fees
    FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE VIEW app.tuition_details AS
SELECT tuition_id, student_id, semester_code AS semester, fee_code, description,
       amount_due, amount_paid, amount_due-amount_paid AS remaining, currency, due_date,
       CASE WHEN amount_paid=amount_due THEN 'paid'
            WHEN amount_paid=0 THEN 'unpaid' ELSE 'partial' END AS payment_status,
       (due_date < CURRENT_DATE AND amount_paid < amount_due) AS is_overdue,
       created_at, updated_at
FROM app.tuition_fees;
CREATE VIEW app.student_tuition_totals AS
SELECT student_id, 'VND'::text AS currency, count(*) AS item_count,
       sum(amount_due) AS total_due, sum(amount_paid) AS total_paid,
       sum(amount_due-amount_paid) AS total_remaining
FROM app.tuition_fees GROUP BY student_id;
COMMENT ON COLUMN app.tuition_fees.student_id IS 'Khóa liên kết nghiệp vụ với Academic; không có foreign key xuyên database.';
COMMENT ON COLUMN app.tuition_fees.amount_paid IS 'Tổng đã đóng giả lập; demo tra cứu, chưa phải sổ giao dịch thanh toán.';
COMMIT;
