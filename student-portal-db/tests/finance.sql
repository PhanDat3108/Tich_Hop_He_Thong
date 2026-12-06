\set ON_ERROR_STOP on
\if :{?inside_reset}
  SAVEPOINT verify_demo;
\else
  BEGIN;
\endif
DO $$ BEGIN
 IF (SELECT count(*) FROM app.tuition_fees) <> 599 THEN RAISE EXCEPTION 'Expected 599 tuition fees'; END IF;
 IF (SELECT total_remaining FROM app.student_tuition_totals WHERE student_id='SV001') IS DISTINCT FROM 5000000 THEN RAISE EXCEPTION 'SV001 total incorrect'; END IF;
 IF (SELECT total_remaining FROM app.student_tuition_totals WHERE student_id='SV004') IS DISTINCT FROM 13000000 THEN RAISE EXCEPTION 'Multi-item total incorrect'; END IF;
 IF (SELECT total_remaining FROM app.student_tuition_totals WHERE student_id='SV002') IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Paid student incorrect'; END IF;
 IF EXISTS(SELECT 1 FROM app.tuition_fees WHERE student_id='SV005') THEN RAISE EXCEPTION 'SV005 must have no fees'; END IF;
 IF (SELECT payment_status FROM app.tuition_details WHERE tuition_id='HP001') IS DISTINCT FROM 'partial' THEN RAISE EXCEPTION 'Status incorrect'; END IF;
 BEGIN
  UPDATE app.tuition_fees SET amount_paid=-1 WHERE tuition_id='HP001';
  RAISE EXCEPTION 'Negative payment accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE app.tuition_fees SET amount_paid=amount_due+1 WHERE tuition_id='HP001';
  RAISE EXCEPTION 'Overpayment accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE app.tuition_fees SET amount_due=0 WHERE tuition_id='HP003';
  RAISE EXCEPTION 'Zero fee accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE app.tuition_fees SET semester_code='2099-1' WHERE tuition_id='HP001';
  RAISE EXCEPTION 'Missing semester accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  INSERT INTO app.tuition_fees(tuition_id,student_id,semester_code,fee_code,description,amount_due,due_date)
  VALUES ('HP999999','SV001','2026-1','TUITION','Duplicate',100,'2026-12-15');
  RAISE EXCEPTION 'Duplicate business key accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 UPDATE app.tuition_fees SET amount_paid=4000000 WHERE tuition_id='HP001';
 IF (SELECT remaining FROM app.tuition_details WHERE tuition_id='HP001') IS DISTINCT FROM 4000000 THEN RAISE EXCEPTION 'Derived balance stale'; END IF;
END $$;
\if :{?inside_reset}
  ROLLBACK TO SAVEPOINT verify_demo;
\else
  ROLLBACK;
\endif
SELECT 'PASS Finance: seed, totals, empty list, constraints, FK, uniqueness, derived balance' AS result;
