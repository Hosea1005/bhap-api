-- 07 Index untuk query utama + bukti plan (Lab sesi 23)
-- Query utama (view gry_query_utama): app_users_id "=" + rentang submitted_at.
-- Index composite: kolom filter "=" dulu, kolom rentang sesudahnya.

DROP INDEX IF EXISTS gry_idx_app_user_submitted;

-- Sebelum index
EXPLAIN PLAN SET STATEMENT_ID = 'GRY_SEBELUM' FOR SELECT * FROM gry_query_utama;
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, 'GRY_SEBELUM', 'BASIC +COST +ROWS'));

-- Kolom pertama index ini sekaligus melayani FK app_users_id.
CREATE INDEX gry_idx_app_user_submitted ON gry_applications (app_users_id, submitted_at);

-- Sesudah index
EXPLAIN PLAN SET STATEMENT_ID = 'GRY_SESUDAH' FOR SELECT * FROM gry_query_utama;
SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY(NULL, 'GRY_SESUDAH', 'BASIC +COST +ROWS'));

DELETE FROM plan_table WHERE statement_id IN ('GRY_SEBELUM', 'GRY_SESUDAH');
COMMIT;
