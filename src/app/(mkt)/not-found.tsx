import Link from 'next/link'

/** Marketing 404 rendered inside MarketingLayout so visitors stay within the public site chrome. */
export default function MarketingNotFound() {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-4 py-16 text-center">
      <p className="text-5xl font-bold text-primary">404</p>
      <h1 className="mt-2 text-2xl font-bold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">The page you are looking for doesn&apos;t exist or has moved.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center rounded-full bg-primary px-6 font-semibold text-white shadow-sm transition hover:bg-primary/90"
        >
          Back home
        </Link>
        <Link
          href="/classroom"
          className="inline-flex min-h-10 items-center rounded-full border border-slate-200 bg-white px-6 font-semibold text-slate-700 transition hover:border-primary/30 hover:text-primary"
        >
          Online Classroom
        </Link>
      </div>
    </div>
  )
}
