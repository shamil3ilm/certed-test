'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

interface Testimonial {
  quote: string
  author: string
  role?: string
}

interface TestimonialSliderProps {
  testimonials: Testimonial[]
}

export default function TestimonialSlider({ testimonials }: TestimonialSliderProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isFading, setIsFading] = useState(false)
  const [pendingIndex, setPendingIndex] = useState<number | null>(null)
  const fadeFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearFallbackTimer = useCallback(() => {
    if (fadeFallbackRef.current !== null) {
      clearTimeout(fadeFallbackRef.current)
      fadeFallbackRef.current = null
    }
  }, [])

  useEffect(() => clearFallbackTimer, [clearFallbackTimer])

  const commitTransition = useCallback(
    (targetIndex: number) => {
      clearFallbackTimer()
      setCurrentIndex(targetIndex)
      setPendingIndex(null)
      setIsFading(false)
    },
    [clearFallbackTimer],
  )

  const transitionTo = useCallback(
    (nextIndex: (current: number) => number) => {
      if (isFading) return

      const targetIndex = nextIndex(currentIndex)
      if (targetIndex === currentIndex) return

      const prefersReducedMotion =
        typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (prefersReducedMotion) {
        setCurrentIndex(targetIndex)
        return
      }

      setPendingIndex(targetIndex)
      setIsFading(true)
      clearFallbackTimer()
      // CSS transitions can skip `transitionend` if backgrounded or suppressed; ensure it settles.
      fadeFallbackRef.current = setTimeout(() => commitTransition(targetIndex), 350)
    },
    [clearFallbackTimer, commitTransition, currentIndex, isFading],
  )

  if (!testimonials || testimonials.length === 0) return null

  const nextTestimonial = () => transitionTo((prev) => (prev === testimonials.length - 1 ? 0 : prev + 1))
  const prevTestimonial = () => transitionTo((prev) => (prev === 0 ? testimonials.length - 1 : prev - 1))
  const goToTestimonial = (index: number) => {
    if (index === currentIndex) return
    transitionTo(() => index)
  }

  const handleTransitionEnd = () => {
    if (!isFading || pendingIndex === null) return
    commitTransition(pendingIndex)
  }

  const currentT = testimonials[currentIndex]
  const testimonialKey = (testimonial: Testimonial) => `${testimonial.author}:${testimonial.role ?? testimonial.quote}`

  return (
    <div className="relative mx-auto w-full max-w-5xl px-4 sm:px-14">
      {/* Desktop Navigation Arrows */}
      <button
        type="button"
        onClick={prevTestimonial}
        className="absolute left-2 top-1/2 z-10 hidden -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-slate-100 bg-white p-3 text-primary shadow-md transition-all hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:flex md:left-0"
        aria-label="Previous testimonial"
      >
        <ChevronLeft size={24} />
      </button>

      <button
        type="button"
        onClick={nextTestimonial}
        className="absolute right-2 top-1/2 z-10 hidden -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-slate-100 bg-white p-3 text-primary shadow-md transition-all hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:flex md:right-0"
        aria-label="Next testimonial"
      >
        <ChevronRight size={24} />
      </button>

      {/* Card Container */}
      <div className="relative flex min-h-[350px] flex-col justify-center rounded-[2rem] border border-slate-100 bg-slate-50 p-8 shadow-sm transition-all duration-300 sm:p-12 md:p-16">
        <div aria-hidden="true" className="absolute left-8 top-6 font-serif text-6xl text-primary opacity-10">
          &ldquo;
        </div>

        <div
          className={`transition-opacity duration-300 ${isFading ? 'opacity-0' : 'opacity-100'} relative z-10 flex w-full flex-col items-center text-center`}
          onTransitionEnd={handleTransitionEnd}
          aria-live="polite"
          aria-atomic="true"
        >
          <p className="mx-auto mb-10 max-w-4xl pt-4 text-base font-medium italic leading-relaxed text-slate-600 md:text-lg">
            &ldquo;{currentT.quote}&rdquo;
          </p>

          <div className="flex flex-col items-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-xl font-bold text-white shadow-sm">
              {currentT.author.charAt(0)}
            </div>
            <p className="text-lg font-bold text-slate-900">{currentT.author}</p>
            {currentT.role && (
              <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-600 md:text-sm">
                {currentT.role}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Arrows & Dots */}
      <div className="mt-8 flex flex-col items-center gap-6">
        <div className="flex gap-6 sm:hidden">
          <button
            type="button"
            onClick={prevTestimonial}
            className="rounded-full border border-slate-200 bg-white p-3 text-primary shadow-md transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            aria-label="Previous testimonial"
          >
            <ChevronLeft size={24} />
          </button>
          <button
            type="button"
            onClick={nextTestimonial}
            className="rounded-full border border-slate-200 bg-white p-3 text-primary shadow-md transition-transform active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            aria-label="Next testimonial"
          >
            <ChevronRight size={24} />
          </button>
        </div>

        {/* Dots */}
        <div className="flex max-w-full flex-wrap justify-center gap-2 px-4">
          {testimonials.map((testimonial, idx) => (
            <button
              key={testimonialKey(testimonial)}
              type="button"
              onClick={() => goToTestimonial(idx)}
              className={`flex min-h-11 min-w-11 items-center justify-center rounded-full transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                idx === currentIndex ? 'text-primary' : 'text-slate-500 hover:text-slate-700'
              }`}
              aria-label={`Go to testimonial ${idx + 1}`}
              aria-current={idx === currentIndex ? 'true' : undefined}
            >
              <span
                aria-hidden="true"
                className={`rounded-full transition-all duration-300 ${
                  idx === currentIndex ? 'h-2.5 w-8 bg-primary' : 'h-2.5 w-2.5 bg-current'
                }`}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
