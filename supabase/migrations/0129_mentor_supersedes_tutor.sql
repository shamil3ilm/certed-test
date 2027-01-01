-- 0129_mentor_supersedes_tutor.sql
--
-- Mentors previously held oversight/calendar/attendance write access via teaches_class()
-- (0043 / 0082) while class content writes, grading, meet links, attachments, enrollments,
-- and calendar/session deletes gated on teaches_class_write() (0079 / 0092), which excluded
-- mentors_class().
--
-- Mentors now hold full tutor-equivalent class write access PLUS superseding authority over
-- tutors within their mentees' classes (enforced in the service/permission layer for document
-- edit/delete and session attribution/exam monitors, and here in RLS via teaches_class_write).
-- Scope remains strictly bounded to classes with an actively mentored enrolled student
-- (public.mentors_class(p_class_id)) — never academy-wide unless the caller is sub_admin/admin.

begin;

create or replace function public.teaches_class_write(p_class_id uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists(
    select 1
    from class_tutors ct
    join profiles p on p.id = ct.tutor_id
    join persona_assignments pa
      on pa.profile_id = ct.tutor_id
     and pa.persona_name = 'tutor'::persona_name
     and pa.scope_type = 'global'::persona_scope_type
     and pa.status = 'active'
    where p.auth_user_id = auth.uid()
      and p.status = 'active'
      and ct.class_id = p_class_id
      and ct.active
  )
  or public.mentors_class(p_class_id)
  or public.is_active_sub_admin()
$$;

comment on function public.teaches_class_write(uuid) is
  'Class write scope (0129): active tutor of the class, mentor of an actively enrolled student (mentors_class), or active global sub_admin.';

revoke all on function public.teaches_class_write(uuid) from public, anon, authenticated;
grant execute on function public.teaches_class_write(uuid) to authenticated, service_role;

commit;
