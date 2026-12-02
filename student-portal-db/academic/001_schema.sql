BEGIN;
CREATE SCHEMA app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END $$;
CREATE TABLE app.majors (
    major_code varchar(20) PRIMARY KEY,
    major_name varchar(150) NOT NULL CHECK (btrim(major_name) <> '')
);
CREATE TABLE app.classes (
    class_code varchar(30) PRIMARY KEY,
    major_code varchar(20) NOT NULL REFERENCES app.majors(major_code),
    cohort_year smallint NOT NULL CHECK (cohort_year BETWEEN 2000 AND 2100)
);
CREATE INDEX classes_major_idx ON app.classes(major_code);
CREATE TABLE app.students (
    student_id varchar(5) PRIMARY KEY CHECK (student_id ~ '^SV[0-9]{3}$'),
    full_name varchar(150) NOT NULL CHECK (btrim(full_name) <> ''),
    class_code varchar(30) NOT NULL REFERENCES app.classes(class_code),
    status varchar(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','suspended','graduated')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX students_class_idx ON app.students(class_code);
CREATE TRIGGER students_updated BEFORE UPDATE ON app.students
    FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE VIEW app.student_profiles AS
SELECT s.student_id, s.full_name, s.class_code AS class_name,
       m.major_name AS major, s.status, s.created_at, s.updated_at
FROM app.students s
JOIN app.classes c ON c.class_code=s.class_code
JOIN app.majors m ON m.major_code=c.major_code;
COMMENT ON TABLE app.students IS 'Nguồn có thẩm quyền về hồ sơ và sự tồn tại của sinh viên. Dữ liệu demo.';
COMMIT;
