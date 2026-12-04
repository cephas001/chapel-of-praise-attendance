-- ============================================================================
-- COPAMS manual Supabase migration
-- ============================================================================
-- Purpose:
--   Applies the student roster import / attendance workbook changes to an
--   existing COPAMS database.
--
-- What this does:
--   1. Adds the Student.hostel column.
--   2. Creates the StudentField / StudentFieldValue registry tables.
--   3. Creates the StudentImportBatch audit table.
--   4. Adds the indexes and foreign keys Prisma expects.
--
-- Safe to run more than once. Existing tables, columns, indexes and foreign
-- keys are left untouched.
--
-- How to run:
--   Supabase Dashboard -> SQL Editor -> New query -> paste this file -> Run.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Core student column
-- ----------------------------------------------------------------------------
alter table if exists "Student"
  add column if not exists "hostel" text;

-- ----------------------------------------------------------------------------
-- 2. Custom student field registry
-- ----------------------------------------------------------------------------
create table if not exists "StudentField" (
  "id"            text        not null,
  "key"           text        not null,
  "label"         text        not null,
  "data_type"     text        not null default 'text',
  "display_order" integer     not null default 0,
  "created_at"    timestamp(3) not null default current_timestamp,

  constraint "StudentField_pkey" primary key ("id")
);

create unique index if not exists "StudentField_key_key"
  on "StudentField" ("key");

create table if not exists "StudentFieldValue" (
  "student_id" text         not null,
  "field_id"   text         not null,
  "value"      text,
  "updated_at" timestamp(3) not null,

  constraint "StudentFieldValue_pkey" primary key ("student_id", "field_id")
);

create index if not exists "StudentFieldValue_student_id_idx"
  on "StudentFieldValue" ("student_id");

create index if not exists "StudentFieldValue_field_id_idx"
  on "StudentFieldValue" ("field_id");

-- ----------------------------------------------------------------------------
-- 3. Import audit table
-- ----------------------------------------------------------------------------
create table if not exists "StudentImportBatch" (
  "id"               text         not null,
  "file_name"        text         not null,
  "created_by_id"    text,
  "mapping"          jsonb        not null,
  "options"          jsonb        not null,
  "rows_read"        integer      not null default 0,
  "rows_valid"       integer      not null default 0,
  "rows_created"     integer      not null default 0,
  "rows_matched"     integer      not null default 0,
  "rows_skipped"     integer      not null default 0,
  "cells_filled"     integer      not null default 0,
  "cells_skipped"    integer      not null default 0,
  "cells_conflicted" integer      not null default 0,
  "fields_created"   integer      not null default 0,
  "status"           text         not null default 'COMPLETED',
  "created_at"       timestamp(3) not null default current_timestamp,

  constraint "StudentImportBatch_pkey" primary key ("id")
);

create index if not exists "StudentImportBatch_created_at_idx"
  on "StudentImportBatch" ("created_at");

-- ----------------------------------------------------------------------------
-- 4. Foreign keys (guarded so the script can be re-run safely)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'StudentFieldValue_student_id_fkey'
  ) then
    alter table "StudentFieldValue"
      add constraint "StudentFieldValue_student_id_fkey"
      foreign key ("student_id") references "Student" ("matric_number")
      on delete cascade on update cascade;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'StudentFieldValue_field_id_fkey'
  ) then
    alter table "StudentFieldValue"
      add constraint "StudentFieldValue_field_id_fkey"
      foreign key ("field_id") references "StudentField" ("id")
      on delete cascade on update cascade;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'StudentImportBatch_created_by_id_fkey'
  ) then
    alter table "StudentImportBatch"
      add constraint "StudentImportBatch_created_by_id_fkey"
      foreign key ("created_by_id") references "User" ("id")
      on delete set null on update cascade;
  end if;
end $$;

commit;

-- ----------------------------------------------------------------------------
-- Optional verification
-- ----------------------------------------------------------------------------
-- select column_name, data_type, is_nullable
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'Student'
-- order by ordinal_position;
