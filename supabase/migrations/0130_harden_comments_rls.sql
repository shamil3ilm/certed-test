-- 0130_harden_comments_rls.sql
--
-- Harden comments_read / comments_insert RLS policies:
--   1. Staff-only resources (`visibility = 'staff'`) must not be readable or
--      commentable by enrolled students via direct comments queries.
--   2. Unlive (scheduled in the future) or expired announcements must not accept
--      or expose student/global comments until published and before expiry.
--   3. Archived/deactivated meet links must not accept or expose student/global comments.
-- Staff/mentors (teaches_class) and admins keep full visibility/commenting access.

begin;

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments
  for insert
  with check (
    public.is_active_admin()
    or (
      author_id = (select p.id from public.profiles p where p.auth_user_id = auth.uid())
      and (
        (
          entity_type = 'submission'
          and exists (
            select 1
            from public.submissions s
            where s.id = comments.entity_id
              and (
                s.student_id = (select p.id from public.profiles p where p.auth_user_id = auth.uid())
                or exists (
                  select 1 from public.assignments a
                  where a.id = s.assignment_id and public.teaches_class(a.class_id)
                )
                or public.mentors_student(s.student_id)
              )
          )
        )
        or (
          entity_type = 'resource'
          and exists (
            select 1
            from public.resources r
            where r.id = comments.entity_id
              and (
                public.teaches_class(r.class_id)
                or (
                  public.is_enrolled(r.class_id)
                  and r.status = 'active'
                  and r.visibility = 'class'::public.document_visibility
                )
              )
          )
        )
        or (
          entity_type = 'meet'
          and exists (
            select 1
            from public.meet_links m
            where m.id = comments.entity_id
              and (
                (m.class_id is not null and public.teaches_class(m.class_id))
                or (
                  m.active
                  and (
                    (m.class_id is null and public.current_status() = 'active'::public.user_status)
                    or (m.class_id is not null and public.is_enrolled(m.class_id))
                  )
                )
              )
          )
        )
        or (
          entity_type = 'announcement'
          and exists (
            select 1
            from public.announcements an
            where an.id = comments.entity_id
              and (
                (an.class_id is not null and public.teaches_class(an.class_id))
                or (
                  an.status = 'active'
                  and (an.publish_at is null or an.publish_at <= now())
                  and (an.expires_at is null or an.expires_at > now())
                  and (
                    (an.class_id is null and public.current_status() = 'active'::public.user_status)
                    or (an.class_id is not null and public.is_enrolled(an.class_id))
                  )
                )
              )
          )
        )
      )
    )
  );

drop policy if exists comments_read on public.comments;
create policy comments_read on public.comments
  for select
  using (
    public.is_active_admin()
    or (
      entity_type = 'submission'
      and exists (
        select 1
        from public.submissions s
        where s.id = comments.entity_id
          and (
            s.student_id = (select p.id from public.profiles p where p.auth_user_id = auth.uid())
            or exists (
              select 1 from public.assignments a
              where a.id = s.assignment_id and public.teaches_class(a.class_id)
            )
            or public.mentors_student(s.student_id)
          )
      )
    )
    or (
      entity_type = 'resource'
      and exists (
        select 1
        from public.resources r
        where r.id = comments.entity_id
          and (
            public.teaches_class(r.class_id)
            or (
              public.is_enrolled(r.class_id)
              and r.status = 'active'
              and r.visibility = 'class'::public.document_visibility
            )
          )
      )
    )
    or (
      entity_type = 'meet'
      and exists (
        select 1
        from public.meet_links m
        where m.id = comments.entity_id
          and (
            (m.class_id is not null and public.teaches_class(m.class_id))
            or (
              m.active
              and (
                (m.class_id is null and public.current_status() = 'active'::public.user_status)
                or (m.class_id is not null and public.is_enrolled(m.class_id))
              )
            )
          )
      )
    )
    or (
      entity_type = 'announcement'
      and exists (
        select 1
        from public.announcements an
        where an.id = comments.entity_id
          and (
            (an.class_id is not null and public.teaches_class(an.class_id))
            or (
              an.status = 'active'
              and (an.publish_at is null or an.publish_at <= now())
              and (an.expires_at is null or an.expires_at > now())
              and (
                (an.class_id is null and public.current_status() = 'active'::public.user_status)
                or (an.class_id is not null and public.is_enrolled(an.class_id))
              )
            )
          )
      )
    )
  );

commit;
