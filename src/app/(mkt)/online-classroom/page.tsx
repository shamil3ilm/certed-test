import Link from 'next/link'
import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { ArrowRight } from 'lucide-react'
import FeatureCard from '@/app/components/FeatureCard'
import SectionWrapper from '@/app/components/SectionWrapper'
import { MARKETING_CLASSROOM_HIGHLIGHTS } from '@/lib/content/marketing'
import { resolvePortalUrl } from '@/lib/routing/host'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Cert-Ed Classroom | Online Classes & Student Portal',
  description:
    'Access the Cert-Ed Academia Classroom for live one-to-one class schedules, study materials, homework, and progress updates — or book a demo session to get started.',
  alternates: { canonical: '/classroom' },
  openGraph: {
    title: 'Cert-Ed Classroom | Online Classes & Student Portal',
    description:
      'Access the Cert-Ed Academia Classroom for live one-to-one class schedules, study materials, homework, and progress updates.',
    url: '/classroom',
    siteName: 'Cert-Ed Academia',
    type: 'website',
  },
}

export default async function MarketingClassroomPage() {
  const hostHeader = (await headers()).get('host')
  const classroomUrl = resolvePortalUrl(hostHeader, process.env.APP_HOSTNAME)
  const displayAppHost = process.env.APP_HOSTNAME?.trim() || 'app.certedacademia.com'

  return (
    <div className="flex flex-col">
      <section className="bg-slate-50 px-4 py-12 text-center text-slate-900">
        <div className="mx-auto max-w-4xl">
          <h1 className="mb-6 text-4xl font-extrabold tracking-tight text-slate-900 md:text-5xl">
            Cert-Ed Online Classroom
          </h1>
          <p className="mx-auto mb-8 max-w-2xl text-xl font-medium leading-relaxed text-slate-600">
            One dedicated online workspace where students, parents, and tutors follow live class schedules, classwork,
            study materials, and academic progress.
          </p>

          <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href={classroomUrl}
              className="flex items-center justify-center gap-2 rounded-full bg-primary px-8 py-3 text-base font-bold text-white shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-primary/90 hover:shadow-xl md:text-lg"
            >
              Open Classroom <ArrowRight size={20} aria-hidden="true" />
            </a>
            <Link
              href="/contact"
              className="flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-8 py-3 text-base font-bold text-slate-800 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:text-primary hover:shadow-md md:text-lg"
            >
              Book a Demo Session
            </Link>
          </div>

          <p className="mt-5 text-sm text-slate-600">
            Already enrolled? Sign in directly at{' '}
            <a
              href={classroomUrl}
              className="font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
            >
              {displayAppHost}
            </a>
            .
          </p>
        </div>
      </section>

      <SectionWrapper id="classroom-overview" className="bg-white">
        <h2 className="sr-only">Classroom Highlights</h2>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {MARKETING_CLASSROOM_HIGHLIGHTS.map((item) => (
            <FeatureCard key={item.title} {...item} />
          ))}
        </div>
      </SectionWrapper>

      <section className="bg-primary px-4 py-20 text-center text-white">
        <div className="mx-auto max-w-4xl">
          <h2 className="mb-6 text-3xl font-bold md:text-4xl">Continue to Classroom</h2>
          <p className="mx-auto mb-10 max-w-2xl text-xl text-slate-100">
            Sign in to view your upcoming classes and work, or reach out to us for a demo session.
          </p>

          <a
            href={classroomUrl}
            className="inline-flex items-center gap-2 rounded-full bg-white px-12 py-4 text-lg font-bold text-primary shadow-xl transition-all duration-300 hover:scale-105 hover:bg-slate-100 hover:shadow-2xl"
          >
            Go to Classroom <ArrowRight size={20} aria-hidden="true" />
          </a>
        </div>
      </section>
    </div>
  )
}
