-- One SQL statement gives details/totals from the same statement snapshot.
-- numeric values serialized as strings deliberately; Node converts after safe-integer checks.
SELECT $1::text AS student_id, 'VND'::text AS currency,
 COALESCE(jsonb_agg(jsonb_build_object(
   'tuition_id', tuition_id, 'semester', semester, 'fee_code', fee_code,
   'description', description, 'amount_due', amount_due::text,
   'amount_paid', amount_paid::text, 'remaining', remaining::text,
   'currency', currency, 'due_date', due_date,
   'payment_status', payment_status, 'is_overdue', is_overdue
 ) ORDER BY semester, tuition_id), '[]'::jsonb) AS items,
 COALESCE(sum(remaining),0)::text AS total_remaining
FROM app.tuition_details WHERE student_id = $1;
