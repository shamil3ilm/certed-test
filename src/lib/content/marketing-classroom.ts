import { BookOpen, Calendar, TrendingUp, type MarketingFeature } from './marketing-shared'

export const MARKETING_CLASSROOM_HIGHLIGHTS: MarketingFeature[] = [
  {
    icon: Calendar,
    title: 'Live Classes & Schedule',
    description:
      'View upcoming one-to-one sessions and weekly timetables automatically aligned to your family’s local timezone.',
  },
  {
    icon: BookOpen,
    title: 'Classwork & Study Material',
    description:
      'Access shared worksheets and notes, submit homework, and read tutor feedback in one calm classroom space.',
  },
  {
    icon: TrendingUp,
    title: 'Progress & Updates',
    description: 'Keep up with attendance, assessment marks, and regular mentor feedback at a glance.',
  },
]
