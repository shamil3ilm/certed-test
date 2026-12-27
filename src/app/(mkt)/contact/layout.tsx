import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Contact Us | Cert-Ed Academia',
  description: 'Get in touch for personalised online tuition. Enquire now for CBSE and ICSE classes.',
  alternates: { canonical: '/contact' },
  openGraph: {
    title: 'Contact Us | Cert-Ed Academia',
    description: 'Get in touch for personalised online tuition. Enquire now for CBSE and ICSE classes.',
    url: '/contact',
    siteName: 'Cert-Ed Academia',
    type: 'website',
  },
}

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
