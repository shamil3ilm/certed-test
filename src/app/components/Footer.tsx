import Link from 'next/link'

const Footer = () => {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="border-t border-primary/20 bg-primary text-slate-100">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-12 md:grid-cols-3">
          <div>
            <h2 className="mb-6 text-xl font-bold text-white">Cert-Ed Academia</h2>
            <p className="mb-4 leading-relaxed text-slate-200/85">
              Providing personalised one-to-one online tuition for CBSE &amp; ICSE students (Classes KG - 12).
            </p>
            <p className="text-slate-200/85">
              Serving students across <strong>India, UK &amp; GCC</strong>.
            </p>
          </div>
          <div>
            <h2 className="mb-6 text-lg font-semibold text-white">Quick Links</h2>
            <ul className="space-y-3">
              <li>
                <Link href="/" className="transition-colors hover:text-white">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/about" className="transition-colors hover:text-white">
                  About Us
                </Link>
              </li>
              <li>
                <Link href="/classes" className="transition-colors hover:text-white">
                  Classes
                </Link>
              </li>
              <li>
                <Link href="/blogs" className="transition-colors hover:text-white">
                  Blogs
                </Link>
              </li>
              <li>
                <Link href="/contact" className="transition-colors hover:text-white">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/classroom" className="transition-colors hover:text-white">
                  Classroom
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <h2 className="mb-6 text-lg font-semibold text-white">Contact Info</h2>
            <ul className="space-y-4 text-slate-200/85">
              <li className="flex items-start">
                <span className="w-20 font-medium text-slate-300">Email:</span>
                <a href="mailto:info@certedacademia.com" className="break-all transition-colors hover:text-white">
                  info@certedacademia.com
                </a>
              </li>
              <li className="flex items-start">
                <span className="w-20 font-medium text-slate-300">Phone:</span>
                <div className="space-y-1">
                  <a href="tel:+917025237833" className="block transition-colors hover:text-white">
                    +91 7025 237 833
                  </a>
                  <a href="tel:+971568900796" className="block transition-colors hover:text-white">
                    +971 56 890 0796
                  </a>
                </div>
              </li>
            </ul>
            <div className="mt-6">
              <Link
                href="/contact"
                className="inline-block rounded-lg bg-secondary-ink px-6 py-2 font-medium text-white transition-colors hover:bg-secondary-ink/90"
              >
                Book a Demo
              </Link>
            </div>
          </div>
        </div>
        <div className="mt-12 border-t border-primary/20 pt-8 text-center text-sm text-slate-300">
          &copy; {currentYear} Cert-Ed Academia. Serving students across India, UK and GCC. All rights reserved.
        </div>
      </div>
    </footer>
  )
}

export default Footer
