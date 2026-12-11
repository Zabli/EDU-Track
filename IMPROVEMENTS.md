# EduTrack – Improvement Plan for Anti-Gravity

You are updating the existing EduTrack app (Next.js + React + Supabase). This file is the full plan. Follow the RULES first, then work through the PHASES **one at a time**.

---

## RULES (read before doing anything)

1. **One phase at a time.** Finish one phase, then STOP and send the report (see Rule 12). Do not start the next phase until I write "Continue to Phase X".
2. **Read before you write.** Before changing a screen, read its existing files. Reuse existing components, styles, helpers and database tables. Do not create a second version of something that already exists.
3. **Do not invent names.** Never guess table names, column names, routes, file paths or function names. Look them up in the code and in the `supabase` folder / migrations. If you cannot find something, STOP and ask me.
4. **Database changes need my approval.** If a phase needs a new table, column or policy:
   - Write the SQL in a new migration file (for example `supabase/migrations/<date>_<short_name>.sql`).
   - Do NOT run it. Show me the full SQL and wait for "approved".
   - Never remove, loosen or disable any Row Level Security (RLS) policy.
   - Every new table that stores academy data must have an `academy_id` column and RLS policies that follow the same pattern as the existing tables.
5. **Do not remove anything not listed here.** Do not delete pages, features, routes or data that this plan does not mention.
6. **No new libraries without asking.** If you need a new package, name it and say why, then wait.
7. **Use exact text.** Where this plan gives text in quotes, use it word for word.
8. **No fake content.** Do not invent statistics, testimonials, academy names, logos or numbers on the landing page or anywhere else. Where an image is needed and none exists, leave a clearly labelled placeholder box (for example "App screenshot goes here").
9. **Already done? Skip it.** If an item already works, say "already done" in the report and do not rebuild it.
10. **Conflicts.** If this plan conflicts with existing code or with `design.md`, STOP and ask. Do not choose on your own.
11. **Mobile must keep working.** Check every changed screen at phone width (375px) and laptop width (1280px).
12. **Report after each phase** in this format:
    - Files changed (list)
    - What I should test, step by step
    - Items skipped or already done, and why
    - Any SQL waiting for approval
    - Questions for me

---

## PHASE 0 – Read and report (NO code changes)

1. Read the whole project.
2. Report:
   - The list of pages/screens for each role (Platform Admin, Principal, Teacher, Student).
   - The list of database tables and their main columns (from migrations or Supabase code).
   - What "Pending Claims" and "Removal Requests" currently do, in plain words.
   - Which items in Phases 1–6 are already done, partly done, or not done.
3. STOP.

---

## PHASE 1 – Design system and visual cleanup (front-end only)

### 1.1 Design rules
Add these rules to `design.md` (keep the existing Stripe-style rules; add, do not replace):
- Corners: 6–8px radius on cards, inputs, buttons and dialogs. No pill-shaped buttons.
- Borders: 1px solid, subtle grey (or the academy's theme colour where a highlight is needed).
- Shadows: no heavy drop shadows. At most a very light shadow on dialogs.
- Focus: every input and button shows a clear coloured outline when selected with keyboard or tap.
- Colours: use the academy's primary and secondary theme colours from its settings.
- Cards: flat, thin border, optional very light background tint.
- Login page form: sits directly on the page background, no floating card box.
- Dialogs/pop-ups (create, edit, confirm): thin 1px border, light overlay behind, same style everywhere.

Then apply these rules to all existing screens.

### 1.2 Academy theme colours
Make sure each academy's primary and secondary colours (from academy settings) apply across all its dashboards (Principal, Teacher, Student). If already working, say so.

### 1.3 Landing page
- Remove floating blobs/shapes and heavy shadows.
- Keep it visual: replace decorations with real app screenshots or a banner showing the app on a laptop and a phone. If no screenshots exist, use labelled placeholder boxes (Rule 8).
- Replace large stat blocks with a horizontal row of feature badges with small icons: "Attendance", "Fees & Arrears", "Tests & Marks", "Teacher Records", "Role-based Access", "Works on Mobile". Do not show made-up numbers.
- Role cards (Principal, Teacher, Student): flat, thin border, light tint.
- Buttons: slightly rounded rectangles with a solid brand-colour border.
- Add a section titled "How It Works" with exactly these three points:
  1. "Each academy gets its own private space. Its records are kept separate from every other academy."
  2. "Principals manage their academy. Teachers see only the classes assigned to them."
  3. "Students see only their own attendance, fees and results."

### 1.4 Login page
- Rectangular inputs with solid borders and clear focus outline.
- One main "Sign In" button (solid rectangle). Secondary links ("Forgot password", "Register academy") placed below it, separated by space.
- Do NOT add an Academy ID / Tenant ID field. If one exists, tell me before removing it.

### 1.5 Tables and action buttons
- Remove drop shadows from all tables (including the student roster).
- Replace floating round action buttons with inline bordered buttons in the table row or header.
- On phone width, tables turn into stacked cards (one card per row).

STOP and report.

---

## PHASE 2 – Navigation, dashboard and states

### 2.1 Navigation
- Remove all "Sign Out" buttons from sub-pages. Keep one Sign Out in the sidebar (and in the "More" menu on phones).
- Group sidebar items under headings: "Overview", "Academics", "People", "Finance", "Requests", "Settings". Use existing pages only; tell me if a page does not fit a group.
- On phones: replace the sidebar with a bottom menu with 5 tabs: Dashboard, Students, Attendance, Fees, More. "More" opens Teachers, Batches, Requests, Settings, Sign Out.

### 2.2 Principal dashboard
- **Getting Started card** (for new academies):
  - Steps in this order: 1) Academy profile, 2) Create batches, 3) Set fee structure, 4) Invite first teacher, 5) Add first students.
  - Each step is marked done automatically by checking the database (for example, step 4 is done when the academy has at least one teacher). No manual ticking.
  - One progress bar with text "X of 5 done". No small progress bar per step.
  - A "Continue setup" button that opens the first unfinished step's page.
  - While setup is incomplete, this card shows at the top of the dashboard. When all 5 are done, show "Setup complete" once, then hide the card for good.
- **Stat boxes:** "Active Students", "Teachers", "Today's Attendance", "Fees".
  - Today's Attendance: show "X of Y batches marked" until all batches are marked, then show the percentage.
  - Fees: show "Collected this month" and "Pending" amounts in PKR.
  - Layout: 2×2 grid on phones, one row of 4 on laptop. Flat style from Phase 1.
- **Quick actions:** "New Admission" and "Invite Teacher" buttons. On phones, use one "+ New" button that opens a small menu with: New Admission, Invite Teacher, Create Batch. Do not add a "Student Portal" button to the principal dashboard.
- **Bell icon:** shows the number of pending requests and opens the Requests page.

### 2.3 Requests (Pending Claims and Removal Requests)
- Using what you found in Phase 0, suggest clearer names for these screens. Do not rename until I approve.
- Every request shows one status: "Pending", "Approved", "Rejected" or "Withdrawn", as a coloured label.
- Pending requests have clear "Approve" and "Reject" buttons. Rejecting asks for an optional reason.
- Show who approved/rejected and when.

### 2.4 Everyday screen states
- Confirmation dialog before any risky action (archive, delete, reject, fee changes).
- Empty states with a helpful message and a button, for example on an empty student list: "No students yet." + "Add your first student".
- Short success/error messages after saving.
- Search box and filters (by batch, status) on the student roster.

### 2.5 Earlier pending fix
- After the Platform Admin approves an academy, the academy's login password/credentials must be shown only once. Check this works; fix it if not.

STOP and report.

---

## PHASE 3 – Students, teachers and batches (database changes likely: follow Rule 4)

### 3.1 Student enrollment form
- "Guardian Name" – required (show *).
- "Guardian Phone" – required (show *), Pakistani mobile format 03XX-XXXXXXX.
- "Second Parent Phone" – optional, same format.
- "Student Phone" – optional, same format.
- "B-form / CNIC Number" – 13 digits, format XXXXX-XXXXXXX-X. Must be unique within the same academy only (the same child may attend two academies).
- "Documents Status" – "Complete" or "Pending". If the number is not available yet, the principal can choose "Pending" and still save the student.
- Batch – can be chosen now or left as "Assign later".
- Privacy: B-form/CNIC and parent phone numbers are visible to the Principal only. Teachers must not see them. Students see only their own.

### 3.2 Archive instead of delete (students and teachers)
- "Archive" button: hides the person from active lists and blocks their login. Blocking must be enforced in the database rules (RLS), not only by hiding buttons. All their past attendance, marks and fee records are kept.
- "Restore" button on archived people.
- "Delete permanently" only appears when the person has no attendance, marks or fee records. Otherwise it is not shown.
- Archived people appear under an "Archived" filter.

### 3.3 Teacher management
- Full editing of teacher profile details.
- Compensation fields:
  - "Pay Type": "Per lecture", "Fixed monthly", "Per student", "Percentage of batch fee".
  - "Amount" (PKR or %).
  - "Effective from" date.
- When pay changes, keep the old rate in a history list. Past payment records must not change.
- Do not add custom per-teacher permissions in this phase.

### 3.4 Batch management
- Full editing: batch name, class/grade, subject(s), schedule/timings, assigned teacher, fee.
- Changing the fee affects future monthly fees only. Past fee records stay as they are.
- Changing the teacher keeps a history of who taught before (with dates).

STOP and report.

---

## PHASE 4 – Fees (database changes likely: follow Rule 4)

### 4.1 Fee structure
- Fees can be set per subject. A student's monthly fee is the total of their subjects (or the batch fee if no subjects are set).
- Each student keeps their own fee amount (some students pay different amounts).

### 4.2 Monthly fees
- A "Generate this month's fees" button for the principal. It creates each active student's fee for the current month.
- It must never create the same month twice for the same student. If clicked again, show "Fees for this month are already generated."
- Tell me in the report what is needed to make this run automatically on the 1st of each month. Do not set up automation without my approval.

### 4.3 Recording payments
- One-tap "Mark Paid" button on each student's monthly fee. It opens a small box with the amount filled in, and the principal can edit the amount.
- If less than the full amount is paid, the unpaid part shows as arrears automatically.
- Arrears are always calculated from unpaid amounts. Nobody types arrears by hand.

### 4.4 Flat fee increase
- "Increase fee" action for a whole batch or subject: adds a fixed amount (for example +200) to each student's own current fee. It does not set everyone to the same fee.
- Show a preview list (student, old fee, new fee) before confirming.
- The increase applies from next month's fees.

### 4.5 Payment proof review
- Students/guardians can upload a payment screenshot.
- The principal sees a "Payment Verification" queue with "Approve" and "Reject" buttons. Approving marks the fee as paid.

### 4.6 Ledger
- A ledger view per student and for the whole academy: date, description, amount charged, amount paid, balance.
- Old ledger entries can never be edited or deleted. Corrections are added as a new "Adjustment" entry with a reason.

STOP and report.

---

## PHASE 5 – Bulk import and audit log

### 5.1 Bulk student import (Excel/CSV)
- "Download template" button giving an Excel/CSV file with the same fields as the enrollment form.
- Upload screen shows a preview table before saving. Rows with problems (missing required field, wrong phone/B-form format, duplicate B-form in this academy) are highlighted with the reason.
- Principal chooses "Import valid rows" or "Cancel".
- Do not send any invites or emails to imported students automatically.
- Ask me before adding any library for reading Excel files (Rule 6).

### 5.2 Audit log
- Check whether an audit log exists. Make sure these actions are recorded with who, what and when: request approvals/rejections, archive/restore/delete of people, fee generation, fee increases, payment approvals, ledger adjustments, pay rate changes.
- The principal can view their academy's audit log (read-only).

STOP and report.

---

## PHASE 6 – Optional (only when I say "Start Phase 6")

### 6.1 Academy picker
- If a user belongs to more than one academy, show a "Choose academy" screen after sign-in. If they belong to one, go straight to their dashboard.

### 6.2 Continue with Google
- Add "Continue with Google" to the login page for principals and teachers. Keep email/password login for everyone.
- A teacher invited by email must sign in with Google using that same email.
- First tell me the exact steps I need to do in the Supabase dashboard to turn on Google sign-in.

STOP and report.
