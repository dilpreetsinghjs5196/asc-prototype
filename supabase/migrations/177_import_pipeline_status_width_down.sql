-- 177 down: intentionally a no-op. Narrowing back to VARCHAR(24) would reject the valid
-- status 'COMPLETED_WITH_EXCEPTIONS' and fail on any row that already uses it.
SELECT 1;
