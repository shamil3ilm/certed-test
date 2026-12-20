-- 0127: update classwork assignment types to homework, practice_sheet, evaluation, quiz, exam.
--
-- Replaces the initial 0071 set (assignment, exam, quiz, test, project) with:
--   - homework (replaces assignment and project; default)
--   - practice_sheet
--   - evaluation (replaces test)
--   - quiz
--   - exam
--
-- Existing rows are migrated before the new CHECK constraint is added so the
-- migration applies cleanly and idempotently on populated databases.

begin;

alter table assignments drop constraint if exists assignments_type_check;

update assignments
set type = case type
  when 'assignment' then 'homework'
  when 'project' then 'homework'
  when 'test' then 'evaluation'
  else type
end
where type in ('assignment', 'project', 'test');

alter table assignments
  alter column type set default 'homework',
  add constraint assignments_type_check
    check (type in ('homework', 'practice_sheet', 'evaluation', 'quiz', 'exam'));

comment on column assignments.type is
  'The kind of classwork: homework (default) | practice_sheet | evaluation | quiz | exam.';

commit;
