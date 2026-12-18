import Link from 'next/link'
import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { ArrowRight } from 'lucide-react'
import FeatureCard from '@/app/components/FeatureCard'
import SectionWrapper from '@/app/components/SectionWrapper'
import { MARKETING_PORTAL_FEATURES, MARKETING_PORTAL_ROLES, MARKETING_PORTAL_STEPS } from '@/lib/content/marketing'
import { resolvePortalUrl } from '@/lib/routing/host'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Learning Portal | Cert-Ed Academia',
  description:
    'Explore the Cert-Ed Academia Learning Portal for live timetables, classwork, grades, attendance, study materials, and mentor updates — then continue directly to sign in.',
}

export default async function PortalPage() {
  const hostHeader = (await headers()).get('host')
  const portalUrl = resolvePortalUrl(hostHeader, process.env.APP_HOSTNAME)
  const displayPortalHost = process.env.APP_HOSTNAME?.trim() || 'app.certedacademia.com'

  return (
    <div className="flex min-h-screen flex-col">
      <section className="bg-slate-50 px-4 py-10 text-center text-slate-900">
        <div className="mx-auto max-w-4xl">
          <h1 className="mb-6 text-4xl font-extrabold tracking-tight text-slate-900 md:text-5xl">
            Cert-Ed Learning Portal
          </h1>
          <p className="mx-auto mb-8 max-w-2xl text-xl font-medium leading-relaxed text-slate-600">
            Our dedicated online portal brings live class timetables, homework, grades, study material, and mentor
            progress tracking together for students, parents, tutors, and mentors.
          </p>

          <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href={portalUrl}
              className="flex items-center justify-center gap-2 rounded-full bg-primary px-8 py-3 text-base font-bold text-white shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-primary/90 hover:shadow-xl md:text-lg"
            >
              Go to Portal <ArrowRight size={20} aria-hidden="true" />
            </a>
            <Link
              href="/contact"
              className="flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-8 py-3 text-base font-bold text-slate-800 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:text-primary hover:shadow-md md:text-lg"
            >
              Book a Demo Session
            </Link>
          </div>

          <p className="mt-5 text-sm text-slate-600">
            Already registered or invited? Continue directly at{' '}
            <a
              href={portalUrl}
              className="font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
            >
              {displayPortalHost}
            </a>
            .
          </p>
        </div>
      </section>

      <SectionWrapper id="portal-features" className="bg-white">
        <div className="mb-12 text-center">
          <h2 className="mb-4 text-3xl font-bold text-slate-900 md:text-4xl">Inside the Portal</h2>
          <p className="mx-auto max-w-2xl text-lg text-slate-600">
            Designed around one-to-one CBSE &amp; ICSE tuition across India, UK &amp; the GCC.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
          {MARKETING_PORTAL_FEATURES.map((feature) => (
            <FeatureCard key={feature.title} {...feature} />
          ))}
        </div>
      </SectionWrapper>

      <SectionWrapper id="portal-roles" className="border-l-8 border-primary bg-slate-50">
        <div className="mb-12 text-center">
          <h2 className="mb-4 text-3xl font-bold text-slate-900 md:text-4xl">Built for Every Role</h2>
          <p className="mx-auto max-w-2xl text-lg text-slate-600">
            Each member sees the classes, schedules, and tools relevant to their role.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
          {MARKETING_PORTAL_ROLES.map((role) => (
            <FeatureCard key={role.title} {...role} />
          ))}
        </div>
      </SectionWrapper>

      <SectionWrapper id="portal-access" className="bg-white">
        <div className="mb-8 text-center">
          <h2 className="text-3xl font-bold text-slate-900">How Portal Access Works</h2>
          <p className="mt-2 text-lg text-slate-600">Private, invite-only accounts keep student records secure.</p>
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {MARKETING_PORTAL_STEPS.map((step, index) => (
            <div
              key={step.title}
              className="group relative flex h-full flex-col rounded-xl border border-slate-100 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
            >
              <div className="mb-4 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary-ink text-xl font-bold text-white shadow-md">
                {index + 1}
              </div>
              <h3 className="mb-3 text-lg font-bold text-slate-900">{step.title}</h3>
              <p className="flex-grow text-sm leading-relaxed text-slate-600">{step.description}</p>
            </div>
          ))}
        </div>
      </SectionWrapper>

      <section className="bg-primary px-4 py-20 text-center text-white">
        <div className="mx-auto max-w-4xl">
          <h2 className="mb-6 text-3xl font-bold md:text-4xl">Continue to the Portal</h2>
          <p className="mx-auto mb-10 max-w-2xl text-xl text-slate-100">
            Sign in to view your classes and assignments, or register with your administrator&apos;s setup code.
          </p>

          <a
            href={portalUrl}
            className="inline-flex items-center gap-2 rounded-full bg-white px-12 py-4 text-lg font-bold text-primary shadow-xl transition-all duration-300 hover:scale-105 hover:bg-slate-100 hover:shadow-2xl"
          >
            Open Portal <ArrowRight size={20} aria-hidden="true" />
          </a>
        </div>
      </section>
    </div>
  )
}
