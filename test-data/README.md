# COPAMS test data

These files are for the dummy database created by
`backend/prisma/dummy-database.sql`.

Use the **Student data → Import roster** tab for the CSV files, and
**Student data → Attendance workbook** for the XLSX checks.

## Setting up the dummy database

1. Create a new, empty Supabase project (do not reuse the real project).
2. Open **SQL Editor → New query**.
3. Paste and run `backend/prisma/dummy-database.sql`.
4. Point a copy of `backend/.env` at the dummy project, or switch
   `DATABASE_URL` while testing and switch it back afterwards.

The script refuses to run if the project already has a `User` table, so it cannot
seed over the real database by accident.

For an existing project that only needs the new roster/workbook changes, run
`backend/prisma/supabase-migration.sql` instead. It is safe to run more than once.

## Test accounts

All accounts use the password `TestPass123!`.

| Email | Role | Notes |
| --- | --- | --- |
| `superadmin@copams.test` | SUPER_ADMIN | Can use the import and workbook tabs |
| `admin@copams.test` | ADMIN | Cannot use the import/workbook tabs |
| `usher@copams.test` | USHER | Scanner/event access |
| `inactive@copams.test` | USHER | Deactivated account |
| `google@copams.test` | USHER | Google-linked account |

## CSV scenarios

| File | What it checks |
| --- | --- |
| `roster-valid.csv` | FT, JUPEB and DE prefixes, digits-only matrics, hostel, quoted commas, unicode, blank level/hostel, custom columns |
| `roster-conflicts.csv` | Fill-only behaviour (default) and overwrite behaviour |
| `roster-duplicates.csv` | Duplicate matric rejection after normalisation |
| `roster-invalid.csv` | Missing matric, invalid matric format and invalid level |
| `roster-ambiguous.csv` | Digits-only matric that could be FT, JUPEB or DE |
| `roster-new-fields.csv` | Matching an existing custom field and creating new fields |
| `roster-header-row-3.csv` | Import with the header row changed to row 3 |
| `roster-semicolon.csv` | Semicolon-delimited CSV detection |

## Suggested workbook checks

Use **Sunday Celebration** and compare the two sheets:

- **Signed in & out**: Ada Okafor, Bola Adeyemi, Chidi Eze, Hannah Müller.
- **Signed in**: everyone above plus Damilola Bello, Efe O'Brien, Fatima Abdul-Rahman, Ifeanyi Okeke.
- **Everyone else**: students with no sign-in for that event.

`Empty Event` has no attendance records, so the first sheet should be empty and
the second sheet should contain every student.

`Choir Rehearsal` is archived and `Youth Convention` is upcoming, so they are
useful for checking event filtering and status behaviour.
