\set ON_ERROR_STOP on
\if :{?inside_reset}
  SAVEPOINT verify_demo;
\else
  BEGIN;
\endif
DO $$ BEGIN
 IF (SELECT count(*) FROM app.students) <> 500 THEN RAISE EXCEPTION 'Expected 500 students'; END IF;
 IF (SELECT full_name FROM app.student_profiles WHERE student_id='SV001') IS DISTINCT FROM 'Nguyễn Văn An' THEN RAISE EXCEPTION 'Profile mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM app.students WHERE student_id='SV999') THEN RAISE EXCEPTION 'SV999 must not exist'; END IF;
 BEGIN
  INSERT INTO app.students(student_id,full_name,class_code) VALUES ('bad','Test','D24CNTT01');
  RAISE EXCEPTION 'Invalid ID accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO app.students(student_id,full_name,class_code) VALUES ('SV998','Test','MISSING');
  RAISE EXCEPTION 'Missing class accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO app.students(student_id,full_name,class_code) VALUES ('SV001','Test','D24CNTT01');
  RAISE EXCEPTION 'Duplicate student accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 UPDATE app.students SET full_name=full_name WHERE student_id='SV001';
 IF (SELECT updated_at>created_at FROM app.students WHERE student_id='SV001') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Timestamp trigger failed'; END IF;
END $$;
\if :{?inside_reset}
  ROLLBACK TO SAVEPOINT verify_demo;
\else
  ROLLBACK;
\endif
SELECT 'PASS Academic: seed, profile, missing ID, validation, FK, uniqueness, timestamp' AS result;
