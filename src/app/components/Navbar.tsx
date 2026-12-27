'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Menu, X } from 'lucide-react'
import { BrandLogo } from '@/lib/ui'

const Navbar = () => {
  const [isOpen, setIsOpen] = useState(false)
  const pathname = usePathname()

  const navLinks = [
    { name: 'Home', href: '/' },
    { name: 'About Us', href: '/about' },
    { name: 'Classes', href: '/classes' },
    { name: 'Blogs', href: '/blogs' },
    { name: 'Contact Us', href: '/contact' },
    { name: 'Classroom', href: '/classroom' },
  ]

  const isActive = (path: string) =>
    path === '/blogs' ? pathname === '/blogs' || pathname.startsWith('/blogs/') : pathname === path

  return (
    <nav
      aria-label="Primary"
      className="sticky top-0 z-50 w-full border-b border-slate-100 bg-white/80 shadow-sm backdrop-blur-md transition-all duration-300"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-20 items-center justify-between">
          <div className="flex flex-shrink-0 items-center">
            <Link href="/" className="flex items-center">
              <BrandLogo alt="Cert-Ed Academia logo for online tuition classes" priority />
            </Link>
          </div>

          {/* Desktop Menu */}
          <div className="hidden md:flex md:items-center md:space-x-1 lg:space-x-3">
            {navLinks.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                aria-current={isActive(link.href) ? 'page' : undefined}
                className={`whitespace-nowrap rounded-lg border px-3 py-2 text-sm font-medium transition-all duration-200 lg:px-4 ${
                  isActive(link.href)
                    ? 'border-primary bg-primary text-white shadow-sm hover:bg-primary/90 hover:shadow-md'
                    : 'border-transparent text-slate-700 hover:border-primary/20 hover:bg-primary/5 hover:text-primary'
                }`}
              >
                {link.name}
              </Link>
            ))}
          </div>

          {/* Mobile Menu Button */}
          <div className="flex items-center md:hidden">
            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              aria-label={isOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isOpen}
              aria-controls="marketing-mobile-menu"
              className="rounded-md p-2 text-slate-700 hover:bg-slate-100 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              {isOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      <div
        id="marketing-mobile-menu"
        aria-hidden={!isOpen}
        className={`absolute left-0 top-full w-full overflow-hidden border-b border-slate-100 bg-white/95 shadow-lg backdrop-blur-md transition-all duration-300 ease-in-out md:hidden ${
          isOpen ? 'visible max-h-[480px] opacity-100' : 'pointer-events-none invisible max-h-0 opacity-0'
        }`}
      >
        <div className="space-y-2 px-4 pb-4 pt-2">
          {navLinks.map((link) => (
            <Link
              key={link.name}
              href={link.href}
              aria-current={isActive(link.href) ? 'page' : undefined}
              tabIndex={isOpen ? undefined : -1}
              onClick={() => setIsOpen(false)}
              className={`block rounded-lg border px-4 py-3 text-base font-medium transition-all duration-200 ${
                isActive(link.href)
                  ? 'border-primary bg-primary text-white hover:bg-primary/90 hover:shadow-md'
                  : 'border-transparent text-slate-700 hover:bg-primary/5 hover:text-primary'
              }`}
            >
              {link.name}
            </Link>
          ))}
        </div>
      </div>
    </nav>
  )
}

export default Navbar
