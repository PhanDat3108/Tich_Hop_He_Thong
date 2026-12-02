-- Node pg: pool.query(sql, [studentId]); $1 is a parameter, never concatenate input.
SELECT student_id, full_name, class_name, major, status
FROM app.student_profiles WHERE student_id = $1;
