import { ReactNode } from 'react'

interface SectionWrapperProps {
  children: ReactNode
  className?: string
  id?: string
}

const SectionWrapper = ({ children, className = '', id = '' }: SectionWrapperProps) => {
  return (
    <section id={id || undefined} className={`w-full py-12 md:py-20 ${className}`}>
      <div className="mx-auto max-w-7xl px-4 md:px-8">{children}</div>
    </section>
  )
}

export default SectionWrapper
