# Manual SQL Tests for Fee Pinning & Batch Management (Migrations 022–023)

Run these checks inside `BEGIN; ... ROLLBACK;` on a **throwaway academy** in the Supabase SQL Editor (acting as an authenticated owner or setting `request.jwt.claim.sub` to the owner's UUID).

---

## Before / After Verification `SELECT`

Run this query **before** and **after** calling `save_batch_with_pinning` to confirm every existing active student's `billed_next_month` stays unchanged:

```sql
SELECT
    s.academy_id,
    s.id AS student_id,
    s.name AS student_name,
    s.class_name,
    CASE
        WHEN fp.id IS NOT NULL THEN
            CASE WHEN fp.is_manual THEN 'fee_plan_manual' ELSE 'fee_plan_auto' END
        WHEN bl.batch_id IS NOT NULL THEN 'batch_link'
        WHEN cf.batch_id IS NOT NULL THEN 'class_name_fallback'
        ELSE 'none'
    END AS resolved_source,
    COALESCE(fp.amount, bl.amount, cf.amount) AS base_monthly_fee,
    COALESCE(s.fee_adjustment, 0) AS fee_adjustment,
    GREATEST(
        0,
        COALESCE(fp.amount, bl.amount, cf.amount) + COALESCE(s.fee_adjustment, 0)
    ) AS billed_next_month
FROM public.students s
LEFT JOIN LATERAL (
    SELECT f.id, f.amount, f.is_manual
    FROM public.fee_plans f
    WHERE f.student_id = s.id
      AND f.active = TRUE
    ORDER BY f.created_at DESC, f.id DESC
    LIMIT 1
) fp ON TRUE
LEFT JOIN LATERAL (
    SELECT b.id AS batch_id, b.default_monthly_fee AS amount
    FROM public.batch_students bs
    JOIN public.batches b ON b.id = bs.batch_id
    WHERE bs.student_id = s.id
      AND bs.left_at IS NULL
      AND b.academy_id = s.academy_id
      AND b.status = 'active'
      AND b.default_monthly_fee IS NOT NULL
    ORDER BY bs.id ASC
    LIMIT 1
) bl ON TRUE
LEFT JOIN LATERAL (
    SELECT b.id AS batch_id, b.default_monthly_fee AS amount
    FROM public.batches b
    WHERE b.academy_id = s.academy_id
      AND b.status = 'active'
      AND LOWER(TRIM(b.class_name)) = LOWER(TRIM(s.class_name))
      AND b.default_monthly_fee IS NOT NULL
    ORDER BY b.id ASC
    LIMIT 1
) cf ON TRUE
WHERE s.status = 'active'
ORDER BY s.academy_id, s.name, s.id;
```

---

## Throwaway-Academy Test Cases (Migrations 022–023)

```sql
-- Run inside BEGIN; ... ROLLBACK; on a throwaway academy as an authenticated owner
-- (or set request.jwt.claim.sub to the owner's UUID).
--
-- Case 1 (Student in two batches):
--   Enroll stu_1 in batch_1 (fee 5000, earlier bs.id) and batch_2 (fee 7000, later bs.id), with no fee_plans row.
--   Call save_batch_with_pinning(batch_2, ..., 9000).
--   Assert: stu_1 gets fee_plans(batch_id = batch_1, amount = 5000, is_manual = FALSE); next bill stays 5000.
--
-- Case 2 (Two active batches with same class_name, no batch_students link):
--   Create batch_a (lower id, class_name 'Class 10', fee NULL) and batch_b (higher id, class_name 'Class 10', fee 4000).
--   Enroll stu_2 ('Class 10', no batch_students link, no fee_plans).
--   Call save_batch_with_pinning(batch_a, ..., 6000).
--   Assert: stu_2 gets fee_plans(batch_id = batch_b, amount = 4000, is_manual = FALSE); next bill stays 4000.
--
-- Case 3 (Student linked to saved batch whose current fee comes from another batch):
--   Link stu_3 to batch_1 (fee 5000, lower bs.id) and batch_2 (fee NULL, higher bs.id).
--   Call save_batch_with_pinning(batch_2, ..., 8000).
--   Assert: stu_3 gets fee_plans(batch_id = batch_1, amount = 5000, is_manual = FALSE).
--
-- Case 4 (Student with manual plan):
--   Give stu_4 active fee_plans(amount = 3000, is_manual = TRUE) and link to batch_1.
--   Call save_batch_with_pinning(batch_1, ..., 8500).
--   Assert: stu_4 still has 1 active fee_plans row with amount = 3000, is_manual = TRUE.
--
-- Case 5 (Class rename pre-pin — OLD class_name):
--   Unlinked stu_5 ('Class 10') matches batch_1 ('Class 10', fee 5000).
--   Call save_batch_with_pinning(batch_1, p_class_name => 'Class 10 Science', p_default_monthly_fee => 5000, ...).
--   Assert: stu_5 gets fee_plans(batch_id = batch_1, amount = 5000, is_manual = FALSE); next bill stays 5000.
--
-- Case 6 (Batch fee 0 and NULL):
--   stu_6 linked to batch_zero (fee 0) -> call save_batch_with_pinning(batch_zero, ..., 0 or 5000):
--   Assert: NO fee_plans row inserted when resolved amount = 0.
--   stu_7 linked to batch_null (fee NULL, no other fee) -> call save_batch_with_pinning(batch_null, ..., 4500):
--   Assert: fee_plans(batch_id = batch_null, amount = 4500, is_manual = FALSE) is inserted.
--
-- Case 7 (Migration 023 — Rename batch into a class_name other students already use):
--   batch_1 (lower UUID): class_name = 'Class 10', default_monthly_fee = 6000.
--   batch_2 (higher UUID): class_name = 'Class 11', default_monthly_fee = 4000.
--   stu_a: class_name = 'Class 11', no batch_students link, no fee_plans row (currently billed 4000 via batch_2).
--   stu_b: class_name = 'Class 12', no batch_students link, no fee_plans row (currently resolves to NULL).
--   Action: Call save_batch_with_pinning(batch_1, p_class_name => 'Class 11', p_default_monthly_fee => 6000, ...).
--   Assert: stu_a gets fee_plans(batch_id = batch_2, amount = 4000, is_manual = FALSE); next bill stays 4000 (not 6000).
--   Action (variant): Rename batch_1 to 'Class 12' with fee 6000.
--   Assert: stu_b (resolved amount was NULL) gets NO fee_plans row from v_new_fee (same if a 'Class 12' batch had fee 0).
```

---

## Permissions Check (Migration 024)

Verify that `anon` cannot execute `save_batch_with_pinning`:

```sql
SELECT
    has_function_privilege(
        'anon',
        'public.save_batch_with_pinning(uuid,text,text,text,text,uuid,numeric)',
        'EXECUTE'
    ) AS anon_can_execute,
    has_function_privilege(
        'authenticated',
        'public.save_batch_with_pinning(uuid,text,text,text,text,uuid,numeric)',
        'EXECUTE'
    ) AS authenticated_can_execute;
-- Expected: anon_can_execute = false, authenticated_can_execute = true
```

---

## Rule for Future Migrations Creating Functions

For every new function created in future migrations:
- Always run `REVOKE EXECUTE ON FUNCTION ... FROM anon, PUBLIC;`
- Only `GRANT EXECUTE ON FUNCTION ... TO authenticated;` (or `service_role` where needed).

---

## Security Definer Helper Hardening Checks (Migration 025)

1. **`anon` gets nothing / `false` / denied** (inside `BEGIN; ... ROLLBACK;`):
```sql
SET LOCAL ROLE anon;
SELECT * FROM public.get_parent_verified_student_ids('<any-parent-uuid>'); -- Expected: 0 rows
SELECT public.is_academy_active('<any-academy-uuid>');                     -- Expected: false
SELECT public.is_teacher_in_academy('<acad-uuid>', '<teacher-uuid>');      -- Expected: false
SELECT public.is_active_teacher_in_academy('<acad-uuid>', '<teacher-uuid>'); -- Expected: false
SELECT has_function_privilege('anon', 'public.is_user_active(uuid)', 'EXECUTE'); -- Expected: false
```

2. **Owner of Academy B gets `false` / 0 rows for Academy A:**
```sql
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '<owner-B-uuid>';
SELECT public.is_academy_active('<acad-A-uuid>');                        -- Expected: false
SELECT public.is_teacher_in_academy('<acad-A-uuid>', '<teacher-A-uuid>'); -- Expected: false
SELECT public.is_active_teacher_in_academy('<acad-A-uuid>', '<teacher-A-uuid>'); -- Expected: false
SELECT * FROM public.get_parent_verified_student_ids('<parent-A-uuid>'); -- Expected: 0 rows
SELECT public.is_user_active('<user-A-uuid>');                           -- Expected: false
```

3. **Real owner of Academy A still works:**
```sql
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '<owner-A-uuid>';
SELECT public.is_academy_active('<acad-A-uuid>');                        -- Expected: true (if active)
SELECT public.is_teacher_in_academy('<acad-A-uuid>', '<teacher-A-uuid>'); -- Expected: true
SELECT public.is_active_teacher_in_academy('<acad-A-uuid>', '<active-teacher-A-uuid>'); -- Expected: true
```

4. **App flows smoke test:**
   - Log in as Platform Admin, Owner, Teacher, and Student -> all reach their dashboards cleanly.
   - Owner opens `/owner/classes` (edit batch & assign teacher), `/owner/teachers` (update pay terms), `/owner/students` -> all work normally.
   - Teacher opens `/teacher` and `/teacher/invite` -> works normally.

---

## Post-027 Lock-Down Checks (`payments` and `fee_invoices`)

After running Migration 027, verify:
- **`anon` has no privileges** on `public.payments` or `public.fee_invoices` (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` all revoked).
- **`authenticated` has `SELECT` only** on `public.payments`, and **`INSERT`, `SELECT` only** on `public.fee_invoices`.
- **Direct `UPDATE` or `DELETE` on `public.payments` fails** with `permission denied` (and verified rows are also protected by `trg_guard_verified_payment_mutation`).
