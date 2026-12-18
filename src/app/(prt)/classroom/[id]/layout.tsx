import type { ReactNode } from 'react'
import { requireClassAccess } from '../access'
import { getActorContext } from '@/lib/session/actor-context'
import { canWriteClass } from '@/lib/permission/class-write'
import { BackLink, PageHeader } from '@/lib/ui'
import { classHeader, classIdentityFor } from '@/lib/services/classes/class-identity'
import { ClassTabs } from './ClassTabs'
import { SubjectSwitcher } from './SubjectSwitcher'

export default async function ClassLayout(props: { params: Promise<{ id: string }>; children: ReactNode }) {
  const params = await props.params

  const { children } = props

  const { course, me } = await requireClassAccess(params.id)
  const actor = await getActorContext()
  // Grading is a writer-only surface: gate the tab on the SAME per-class authority
  // the grade actions enforce (canWriteClass), not the global viewGrading capability or
  // read/oversight access (canManageClass) - otherwise a user who grades class Y but
  // only attends or mentors class X would be shown a Grading tab on X.
  const canGrade = actor.capabilities.allowed.has('viewGrading') && (await canWriteClass(me, course.id))

  // Who and what this class is for, resolved live, plus the student's other subjects this
  // viewer can open. Null only when there is no single student to lead with.
  const identity = await classIdentityFor(me, course.id)
  // The PERSON leads, the subject qualifies - for every viewer, including one who teaches this
  // student a single subject and so has nothing to switch to. See classHeader.
  const header = classHeader(course, identity)

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6 lg:p-8">
      <BackLink href="/classroom">Back to classes</BackLink>

      <PageHeader title={header.title} description={header.description} />

      {identity && identity.options.length >= 2 && (
        <div className="mt-3">
          <SubjectSwitcher studentName={identity.studentName} options={identity.options} classId={course.id} />
        </div>
      )}

      <div className="mt-4 border-b border-slate-200">
        <ClassTabs id={course.id} canGrade={canGrade} />
      </div>

      <div className="mt-6">{children}</div>
    </main>
  )
}
