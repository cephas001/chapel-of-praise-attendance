-- ============================================================================
-- COPAMS dummy database
-- ============================================================================
-- Creates a complete, disposable COPAMS database with realistic test data.
--
-- USE THIS ONLY IN A FRESH SUPABASE PROJECT (or a fresh local Postgres DB).
-- The script deliberately refuses to run if a User table already exists, so it
-- cannot seed over the real database by mistake.
--
-- Login accounts (password for all of them: TestPass123!)
--   superadmin@copams.test   SUPER_ADMIN
--   admin@copams.test        ADMIN
--   usher@copams.test        USHER
--   inactive@copams.test     USHER, deactivated account
--   google@copams.test       USHER, Google-linked account
--
-- What is seeded:
--   * users across every role, unit and active/inactive state
--   * students with FT, JUPEB and DE matric numbers, including edge cases
--   * the new Student.hostel column
--   * custom student fields and values
--   * events in every status, including archived and empty events
--   * attendance with sign-in only, sign-out only, both and none
--   * event access, scanner/arranger assignments, inbox messages
--   * one sample roster import audit record
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public."User"') is not null then
    raise exception
      'COPAMS dummy database refused: this project already has tables. Run this on a fresh dummy project only.';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- Schema
-- ----------------------------------------------------------------------------
create schema if not exists "public";

create type "Role" as enum ('USHER', 'ADMIN', 'SUPER_ADMIN');
create type "Unit" as enum ('USHER', 'DRAMA', 'MEDIA', 'CHOIR', 'TECHNICAL', 'ACADEMIC', 'BIBLE_STUDY', 'BROTHERS', 'EVANGELISM', 'PRAYER', 'PROTOCOL', 'SISTERS', 'WELFARE', 'EDITORIAL', 'OTHER');
create type "TaskType" as enum ('SCANNER', 'ARRANGER');
create type "EventStatus" as enum ('UPCOMING', 'SIGN_IN_ACTIVE', 'SYNCING_PHASE', 'SIGN_OUT_ACTIVE', 'COMPLETED', 'ARCHIVED');
create type "ScanType" as enum ('SIGN_IN', 'SIGN_OUT');

create table "User" (
  "id"            text not null,
  "username"      text,
  "password_hash" text not null,
  "first_name"    text,
  "last_name"     text,
  "role"          "Role" not null default 'USHER',
  "is_active"     boolean not null default true,
  "created_at"    timestamp(3) not null default current_timestamp,
  "last_active"   timestamp(3) not null default current_timestamp,
  "unit"          "Unit" not null default 'USHER',
  "email"         text not null,
  "auth_provider" text,
  "google_id"     text,
  "avatar_url"    text,
  constraint "User_pkey" primary key ("id")
);

create table "Student" (
  "matric_number" text not null,
  "first_name"    text,
  "last_name"     text,
  "department"    text,
  "level"         integer,
  "hostel"        text,
  constraint "Student_pkey" primary key ("matric_number")
);

create table "StudentField" (
  "id"            text not null,
  "key"           text not null,
  "label"         text not null,
  "data_type"     text not null default 'text',
  "display_order" integer not null default 0,
  "created_at"    timestamp(3) not null default current_timestamp,
  constraint "StudentField_pkey" primary key ("id")
);

create table "StudentFieldValue" (
  "student_id" text not null,
  "field_id"   text not null,
  "value"      text,
  "updated_at" timestamp(3) not null,
  constraint "StudentFieldValue_pkey" primary key ("student_id", "field_id")
);

create table "StudentImportBatch" (
  "id"               text not null,
  "file_name"        text not null,
  "created_by_id"    text,
  "mapping"          jsonb not null,
  "options"          jsonb not null,
  "rows_read"        integer not null default 0,
  "rows_valid"       integer not null default 0,
  "rows_created"     integer not null default 0,
  "rows_matched"     integer not null default 0,
  "rows_skipped"     integer not null default 0,
  "cells_filled"     integer not null default 0,
  "cells_skipped"    integer not null default 0,
  "cells_conflicted" integer not null default 0,
  "fields_created"   integer not null default 0,
  "status"           text not null default 'COMPLETED',
  "created_at"       timestamp(3) not null default current_timestamp,
  constraint "StudentImportBatch_pkey" primary key ("id")
);

create table "Event" (
  "id"            text not null,
  "name"          text not null,
  "description"   text,
  "date"          timestamp(3) not null,
  "status"        "EventStatus" not null default 'UPCOMING',
  "is_archived"   boolean not null default false,
  "created_at"    timestamp(3) not null default current_timestamp,
  "unlock_pin"    text not null,
  "created_by_id" text not null,
  constraint "Event_pkey" primary key ("id")
);

create table "AttendanceRecord" (
  "id"            text not null,
  "scan_type"     "ScanType" not null,
  "scanned_at"    timestamp(3) not null,
  "synced_at"     timestamp(3) not null default current_timestamp,
  "event_id"      text not null,
  "matric_number" text not null,
  "usher_id"      text,
  constraint "AttendanceRecord_pkey" primary key ("id")
);

create table "EventAccess" (
  "id"          text not null,
  "user_id"     text not null,
  "event_id"    text not null,
  "unlocked_at" timestamp(3) not null default current_timestamp,
  constraint "EventAccess_pkey" primary key ("id")
);

create table "Zone" (
  "id"         text not null,
  "name"       text not null,
  "prefix"     text not null,
  "is_default" boolean not null default true,
  constraint "Zone_pkey" primary key ("id")
);

create table "Assignment" (
  "id"         text not null,
  "user_id"    text not null,
  "event_id"   text not null,
  "zone_name"  text not null,
  "task_type"  "TaskType" not null,
  "is_primary" boolean not null default true,
  "created_at" timestamp(3) not null default current_timestamp,
  constraint "Assignment_pkey" primary key ("id")
);

create table "Message" (
  "id"         text not null,
  "user_id"    text not null,
  "title"      text not null,
  "body"       text not null,
  "is_read"    boolean not null default false,
  "created_at" timestamp(3) not null default current_timestamp,
  constraint "Message_pkey" primary key ("id")
);

create unique index "User_username_key" on "User"("username");
create unique index "User_email_key" on "User"("email");
create unique index "StudentField_key_key" on "StudentField"("key");
create index "StudentFieldValue_student_id_idx" on "StudentFieldValue"("student_id");
create index "StudentFieldValue_field_id_idx" on "StudentFieldValue"("field_id");
create index "StudentImportBatch_created_at_idx" on "StudentImportBatch"("created_at");
create unique index "Event_unlock_pin_key" on "Event"("unlock_pin");
create index "AttendanceRecord_usher_id_idx" on "AttendanceRecord"("usher_id");
create index "AttendanceRecord_event_id_scanned_at_idx" on "AttendanceRecord"("event_id", "scanned_at");
create unique index "AttendanceRecord_event_id_matric_number_scan_type_key" on "AttendanceRecord"("event_id", "matric_number", "scan_type");
create unique index "EventAccess_user_id_event_id_key" on "EventAccess"("user_id", "event_id");
create unique index "Zone_name_key" on "Zone"("name");
create index "Assignment_event_id_idx" on "Assignment"("event_id");
create unique index "Assignment_user_id_event_id_zone_name_key" on "Assignment"("user_id", "event_id", "zone_name");
create index "Message_user_id_created_at_idx" on "Message"("user_id", "created_at");
create index "Message_user_id_is_read_idx" on "Message"("user_id", "is_read");

alter table "StudentFieldValue" add constraint "StudentFieldValue_student_id_fkey" foreign key ("student_id") references "Student"("matric_number") on delete cascade on update cascade;
alter table "StudentFieldValue" add constraint "StudentFieldValue_field_id_fkey" foreign key ("field_id") references "StudentField"("id") on delete cascade on update cascade;
alter table "StudentImportBatch" add constraint "StudentImportBatch_created_by_id_fkey" foreign key ("created_by_id") references "User"("id") on delete set null on update cascade;
alter table "Event" add constraint "Event_created_by_id_fkey" foreign key ("created_by_id") references "User"("id") on delete restrict on update cascade;
alter table "AttendanceRecord" add constraint "AttendanceRecord_event_id_fkey" foreign key ("event_id") references "Event"("id") on delete cascade on update cascade;
alter table "AttendanceRecord" add constraint "AttendanceRecord_matric_number_fkey" foreign key ("matric_number") references "Student"("matric_number") on delete restrict on update cascade;
alter table "AttendanceRecord" add constraint "AttendanceRecord_usher_id_fkey" foreign key ("usher_id") references "User"("id") on delete set null on update cascade;
alter table "EventAccess" add constraint "EventAccess_user_id_fkey" foreign key ("user_id") references "User"("id") on delete cascade on update cascade;
alter table "EventAccess" add constraint "EventAccess_event_id_fkey" foreign key ("event_id") references "Event"("id") on delete cascade on update cascade;
alter table "Assignment" add constraint "Assignment_user_id_fkey" foreign key ("user_id") references "User"("id") on delete cascade on update cascade;
alter table "Assignment" add constraint "Assignment_event_id_fkey" foreign key ("event_id") references "Event"("id") on delete cascade on update cascade;
alter table "Message" add constraint "Message_user_id_fkey" foreign key ("user_id") references "User"("id") on delete cascade on update cascade;

-- ----------------------------------------------------------------------------
-- Users
-- ----------------------------------------------------------------------------
-- All accounts use the password: TestPass123!
insert into "User" ("id", "username", "password_hash", "first_name", "last_name", "role", "is_active", "created_at", "last_active", "unit", "email", "auth_provider", "google_id", "avatar_url") values
  ('11111111-1111-4111-8111-111111111111', 'superadmin', '$2b$10$smErLpCIxfDzYTzcChUf/eTDBNK8Ig1n96rA98YVKGkL/nSw8O/vi', 'Ada', 'Admin', 'SUPER_ADMIN', true, current_timestamp - interval '90 days', current_timestamp, 'USHER', 'superadmin@copams.test', 'password', null, null),
  ('22222222-2222-4222-8222-222222222222', 'admin', '$2b$10$smErLpCIxfDzYTzcChUf/eTDBNK8Ig1n96rA98YVKGkL/nSw8O/vi', 'Ben', 'Manager', 'ADMIN', true, current_timestamp - interval '60 days', current_timestamp - interval '1 day', 'MEDIA', 'admin@copams.test', 'password', null, null),
  ('33333333-3333-4333-8333-333333333333', 'usher', '$2b$10$smErLpCIxfDzYTzcChUf/eTDBNK8Ig1n96rA98YVKGkL/nSw8O/vi', 'Chika', 'Usher', 'USHER', true, current_timestamp - interval '30 days', current_timestamp - interval '2 hours', 'USHER', 'usher@copams.test', 'password', null, null),
  ('44444444-4444-4444-8444-444444444444', 'inactive', '$2b$10$smErLpCIxfDzYTzcChUf/eTDBNK8Ig1n96rA98YVKGkL/nSw8O/vi', 'Dami', 'Inactive', 'USHER', false, current_timestamp - interval '45 days', current_timestamp - interval '20 days', 'CHOIR', 'inactive@copams.test', 'password', null, null),
  ('55555555-5555-4555-8555-555555555555', 'googleuser', '$2b$10$smErLpCIxfDzYTzcChUf/eTDBNK8Ig1n96rA98YVKGkL/nSw8O/vi', 'Emeka', 'Google', 'USHER', true, current_timestamp - interval '10 days', current_timestamp, 'PROTOCOL', 'google@copams.test', 'google', 'test-google-uid-123', null)
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Students
-- ----------------------------------------------------------------------------
insert into "Student" ("matric_number", "first_name", "last_name", "department", "level", "hostel") values
  ('FT2024001', 'Ada', 'Okafor', 'Computer Science', 200, 'Queen Amina Hall'),
  ('FT2024002', 'Bola', 'Adeyemi', 'Accounting', 300, 'Nelson Mandela Hall'),
  ('JUPEB2024001', 'Chidi', 'Eze', 'JUPEB', null, 'St. Peter''s Hall'),
  ('DE2024001', 'Damilola', 'Bello', 'Direct Entry', 100, 'Off Campus'),
  ('FT0001', 'Efe', 'O''Brien', 'Mass Communication', 400, 'Mary Slessor Hall'),
  ('JUPEB0002', 'Fatima', 'Abdul-Rahman', 'Science', 100, null),
  ('FT2024005', null, 'Ibrahim', null, null, null),
  ('DE2024002', 'Grace', 'Nwosu', 'Business Administration and Management', 500, 'Grace Hall'),
  ('FT2024006', 'Hannah', 'Müller', 'Music', 200, 'International Hostel'),
  ('FT2024007', 'Ifeanyi', 'Okeke', 'Engineering', 300, 'A'),
  ('FT2024008', 'Jumoke', 'Adebayo', 'Law', 400, 'Off Campus'),
  ('FT2024009', 'Kelechi', 'Nnamdi', 'Medicine', 500, 'Queen Esther Hall'),
  ('JUPEB2024003', 'Lami', 'Garba', 'JUPEB', 100, 'St. Peter''s Hall'),
  ('FT2024010', 'Moses', 'Etim', 'Theology', 100, 'Off Campus')
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Custom fields
-- ----------------------------------------------------------------------------
insert into "StudentField" ("id", "key", "label", "data_type", "display_order") values
  ('f0000000-0000-4000-8000-000000000001', 'phone', 'Phone Number', 'text', 1),
  ('f0000000-0000-4000-8000-000000000002', 'guardian_name', 'Guardian Name', 'text', 2),
  ('f0000000-0000-4000-8000-000000000003', 'hostel_room', 'Hostel Room', 'text', 3),
  ('f0000000-0000-4000-8000-000000000004', 'blood_group', 'Blood Group', 'text', 4),
  ('f0000000-0000-4000-8000-000000000005', 'emergency_contact', 'Emergency Contact', 'text', 5)
on conflict do nothing;

insert into "StudentFieldValue" ("student_id", "field_id", "value", "updated_at") values
  ('FT2024001', 'f0000000-0000-4000-8000-000000000001', '08030000001', current_timestamp),
  ('FT2024001', 'f0000000-0000-4000-8000-000000000002', 'Mr Okafor', current_timestamp),
  ('FT2024001', 'f0000000-0000-4000-8000-000000000003', 'QA-204', current_timestamp),
  ('FT2024002', 'f0000000-0000-4000-8000-000000000002', 'Mrs Adeyemi', current_timestamp),
  ('FT2024002', 'f0000000-0000-4000-8000-000000000005', '08030000005', current_timestamp),
  ('JUPEB2024001', 'f0000000-0000-4000-8000-000000000001', '08030000002', current_timestamp),
  ('FT0001', 'f0000000-0000-4000-8000-000000000004', 'O+', current_timestamp),
  ('DE2024002', 'f0000000-0000-4000-8000-000000000001', '08030000008', current_timestamp),
  ('DE2024002', 'f0000000-0000-4000-8000-000000000002', 'Dr Nwosu', current_timestamp),
  ('DE2024002', 'f0000000-0000-4000-8000-000000000003', 'GH-12', current_timestamp),
  ('FT2024006', 'f0000000-0000-4000-8000-000000000005', '08030000009', current_timestamp),
  ('FT2024010', 'f0000000-0000-4000-8000-000000000004', null, current_timestamp)
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Events
-- ----------------------------------------------------------------------------
insert into "Event" ("id", "name", "description", "date", "status", "is_archived", "unlock_pin", "created_by_id") values
  ('e0000000-0000-4000-8000-000000000001', 'Sunday Celebration', 'Weekly Sunday service attendance.', current_timestamp - interval '3 days', 'SIGN_IN_ACTIVE', false, 'TEST-PIN-001', '11111111-1111-4111-8111-111111111111'),
  ('e0000000-0000-4000-8000-000000000002', 'Midweek Bible Study', 'Wednesday Bible study.', current_timestamp - interval '14 days', 'COMPLETED', false, 'TEST-PIN-002', '11111111-1111-4111-8111-111111111111'),
  ('e0000000-0000-4000-8000-000000000003', 'Youth Convention', 'Upcoming youth event with no attendance yet.', current_timestamp + interval '21 days', 'UPCOMING', false, 'TEST-PIN-003', '22222222-2222-4222-8222-222222222222'),
  ('e0000000-0000-4000-8000-000000000004', 'Choir Rehearsal', 'Archived event used to test archive filtering.', current_timestamp - interval '30 days', 'ARCHIVED', true, 'TEST-PIN-004', '22222222-2222-4222-8222-222222222222'),
  ('e0000000-0000-4000-8000-000000000005', 'Ushers Retreat', 'Event in the lock-and-sync phase.', current_timestamp - interval '2 days', 'SYNCING_PHASE', false, 'TEST-PIN-005', '11111111-1111-4111-8111-111111111111'),
  ('e0000000-0000-4000-8000-000000000006', 'Christmas Carol', 'Event in the sign-out phase.', current_timestamp - interval '1 day', 'SIGN_OUT_ACTIVE', false, 'TEST-PIN-006', '22222222-2222-4222-8222-222222222222'),
  ('e0000000-0000-4000-8000-000000000007', 'Empty Event', 'No attendance records at all.', current_timestamp + interval '7 days', 'UPCOMING', false, 'TEST-PIN-007', '11111111-1111-4111-8111-111111111111'),
  ('e0000000-0000-4000-8000-000000000008', 'End of Year Thanksgiving & Awards Night', 'Long event name for layout and filename testing.', current_timestamp - interval '45 days', 'COMPLETED', false, 'TEST-PIN-008', '11111111-1111-4111-8111-111111111111')
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Attendance records
-- ----------------------------------------------------------------------------
-- Event 1: a mix of both, sign-in only, sign-out only and no attendance.
insert into "AttendanceRecord" ("id", "scan_type", "scanned_at", "event_id", "matric_number", "usher_id") values
  ('a0000000-0000-4000-8000-000000000001', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '2 hours', 'e0000000-0000-4000-8000-000000000001', 'FT2024001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000002', 'SIGN_OUT', current_timestamp - interval '3 days' - interval '30 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000003', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '110 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024002', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000004', 'SIGN_OUT', current_timestamp - interval '3 days' - interval '20 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024002', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000005', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '100 minutes', 'e0000000-0000-4000-8000-000000000001', 'JUPEB2024001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000006', 'SIGN_OUT', current_timestamp - interval '3 days' - interval '10 minutes', 'e0000000-0000-4000-8000-000000000001', 'JUPEB2024001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000007', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '90 minutes', 'e0000000-0000-4000-8000-000000000001', 'DE2024001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000008', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '80 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT0001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000009', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '70 minutes', 'e0000000-0000-4000-8000-000000000001', 'JUPEB0002', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000010', 'SIGN_OUT', current_timestamp - interval '3 days' - interval '60 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024005', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000011', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '55 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024006', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000012', 'SIGN_OUT', current_timestamp - interval '3 days' - interval '5 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024006', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000013', 'SIGN_IN',  current_timestamp - interval '3 days' - interval '50 minutes', 'e0000000-0000-4000-8000-000000000001', 'FT2024007', '33333333-3333-4333-8333-333333333333'),

  ('a0000000-0000-4000-8000-000000000014', 'SIGN_IN',  current_timestamp - interval '14 days' - interval '2 hours', 'e0000000-0000-4000-8000-000000000002', 'FT2024007', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000015', 'SIGN_OUT', current_timestamp - interval '14 days' - interval '30 minutes', 'e0000000-0000-4000-8000-000000000002', 'FT2024007', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000016', 'SIGN_IN',  current_timestamp - interval '14 days' - interval '90 minutes', 'e0000000-0000-4000-8000-000000000002', 'FT2024008', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000017', 'SIGN_IN',  current_timestamp - interval '14 days' - interval '80 minutes', 'e0000000-0000-4000-8000-000000000002', 'FT2024009', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000018', 'SIGN_OUT', current_timestamp - interval '14 days' - interval '10 minutes', 'e0000000-0000-4000-8000-000000000002', 'FT2024009', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000019', 'SIGN_IN',  current_timestamp - interval '14 days' - interval '70 minutes', 'e0000000-0000-4000-8000-000000000002', 'FT2024010', '55555555-5555-4555-8555-555555555555'),

  ('a0000000-0000-4000-8000-000000000020', 'SIGN_IN',  current_timestamp - interval '30 days' - interval '2 hours', 'e0000000-0000-4000-8000-000000000004', 'FT2024001', '33333333-3333-4333-8333-333333333333'),
  ('a0000000-0000-4000-8000-000000000021', 'SIGN_OUT', current_timestamp - interval '30 days' - interval '30 minutes', 'e0000000-0000-4000-8000-000000000004', 'FT2024001', '33333333-3333-4333-8333-333333333333'),

  ('a0000000-0000-4000-8000-000000000022', 'SIGN_IN',  current_timestamp - interval '2 days' - interval '2 hours', 'e0000000-0000-4000-8000-000000000005', 'JUPEB2024003', '55555555-5555-4555-8555-555555555555'),

  ('a0000000-0000-4000-8000-000000000023', 'SIGN_OUT', current_timestamp - interval '1 day' - interval '30 minutes', 'e0000000-0000-4000-8000-000000000006', 'FT2024002', '33333333-3333-4333-8333-333333333333')
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Event access, assignments and messages
-- ----------------------------------------------------------------------------
insert into "EventAccess" ("id", "user_id", "event_id", "unlocked_at") values
  ('c0000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'e0000000-0000-4000-8000-000000000001', current_timestamp - interval '3 days'),
  ('c0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'e0000000-0000-4000-8000-000000000001', current_timestamp - interval '3 days'),
  ('c0000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'e0000000-0000-4000-8000-000000000002', current_timestamp - interval '14 days')
on conflict do nothing;

insert into "Zone" ("id", "name", "prefix", "is_default") values
  ('b0000000-0000-4000-8000-000000000001', 'A1', 'A', true),
  ('b0000000-0000-4000-8000-000000000002', 'A2', 'A', true),
  ('b0000000-0000-4000-8000-000000000003', 'B1', 'B', true),
  ('b0000000-0000-4000-8000-000000000004', 'CHOIR & MEDIA', 'CHOIR', false)
on conflict do nothing;

insert into "Assignment" ("id", "user_id", "event_id", "zone_name", "task_type", "is_primary") values
  ('d0000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'e0000000-0000-4000-8000-000000000001', 'A1', 'SCANNER', true),
  ('d0000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'e0000000-0000-4000-8000-000000000001', 'A1', 'ARRANGER', true),
  ('d0000000-0000-4000-8000-000000000003', '55555555-5555-4555-8555-555555555555', 'e0000000-0000-4000-8000-000000000002', 'CHOIR & MEDIA', 'SCANNER', false)
on conflict do nothing;

insert into "Message" ("id", "user_id", "title", "body", "is_read", "created_at") values
  ('0a000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'Welcome to COPAMS', 'Your usher account is ready. Open the scanner to begin.', false, current_timestamp - interval '2 days'),
  ('0a000000-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'Sunday assignment', 'You are scanning at zone A1 this Sunday.', true, current_timestamp - interval '3 days'),
  ('0a000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'Roster published', 'The Midweek Bible Study roster has been published.', false, current_timestamp - interval '10 days'),
  ('0a000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Backup reminder', 'Download the scan log after each event.', true, current_timestamp - interval '5 days')
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- Sample roster import audit record
-- ----------------------------------------------------------------------------
insert into "StudentImportBatch" (
  "id", "file_name", "created_by_id", "mapping", "options",
  "rows_read", "rows_valid", "rows_created", "rows_matched", "rows_skipped",
  "cells_filled", "cells_skipped", "cells_conflicted", "fields_created", "status"
) values (
  '1b000000-0000-4000-8000-000000000001',
  'roster-valid.csv',
  '11111111-1111-4111-8111-111111111111',
  '[{"columnIndex":0,"header":"Matric No","targetType":"core","targetKey":"matric_number","targetLabel":"Matric Number"},{"columnIndex":1,"header":"First Name","targetType":"core","targetKey":"first_name","targetLabel":"First Name"},{"columnIndex":2,"header":"Last Name","targetType":"core","targetKey":"last_name","targetLabel":"Last Name"},{"columnIndex":3,"header":"Department","targetType":"core","targetKey":"department","targetLabel":"Department"},{"columnIndex":4,"header":"Level","targetType":"core","targetKey":"level","targetLabel":"Level"},{"columnIndex":5,"header":"Hostel","targetType":"core","targetKey":"hostel","targetLabel":"Hostel"}]'::jsonb,
  '{"createMissing":true,"overwrite":false}'::jsonb,
  4, 4, 4, 0, 0, 12, 0, 0, 0, 'COMPLETED'
)
on conflict do nothing;

commit;
