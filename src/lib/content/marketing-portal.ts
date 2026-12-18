import {
  Calendar,
  ClipboardList,
  Clock,
  FileText,
  FolderOpen,
  GraduationCap,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
  type MarketingClassStep,
  type MarketingFeature,
} from './marketing-shared'

export const MARKETING_PORTAL_FEATURES: MarketingFeature[] = [
  {
    icon: Calendar,
    title: 'Timetable & Calendar in Your Timezone',
    description:
      'Weekly recurring slots, upcoming one-off classes, exam dates, and reminders appear automatically in each family’s local timezone.',
  },
  {
    icon: ClipboardList,
    title: 'Classwork, Submissions & Feedback',
    description:
      'A structured classroom workspace for Homeworks, Practice Sheets, Evaluations, Quizzes, and Exams with file uploads and discussion comments.',
  },
  {
    icon: Clock,
    title: 'Session Timings & Attendance',
    description:
      'Live class join links alongside verified session logs and attendance records, giving tutors, mentors, and students full clarity.',
  },
  {
    icon: TrendingUp,
    title: 'Grades & PDF Report Cards',
    description:
      'Track scores and tutor feedback across subjects and download clear academic report cards reviewed regularly with parents.',
  },
  {
    icon: FolderOpen,
    title: 'Shared Resources & Study Material',
    description:
      'Syllabus notes, practice sheets, question papers, and past revisions stay organised by subject inside every class.',
  },
  {
    icon: ShieldCheck,
    title: 'Invite-Only Access & Child Safety',
    description:
      'Every student and staff member activates with an 8-character setup code, role-scoped permissions, and age-aware guardian consent.',
  },
]

export const MARKETING_PORTAL_ROLES: MarketingFeature[] = [
  {
    icon: GraduationCap,
    title: 'For Students',
    description:
      'Join scheduled classes, check homework deadlines, upload completed work, read teacher feedback, and follow your grades in one place.',
  },
  {
    icon: UserCheck,
    title: 'For Tutors',
    description:
      'Publish classwork, mark submissions and offline evaluations, upload study resources, record class sessions, and review working hours.',
  },
  {
    icon: Users,
    title: 'For Mentors & Families',
    description:
      'Monitor mentee attendance, upcoming assessments, progress trends, and tutor observations so parents stay informed without guesswork.',
  },
  {
    icon: FileText,
    title: 'For Administration',
    description:
      'Coordinate enrollments, timetables, announcements, user access, and billing receipts or tutor payslips under one academy roof.',
  },
]

export const MARKETING_PORTAL_STEPS: MarketingClassStep[] = [
  {
    title: 'Enrol Through a Demo',
    description:
      'New families begin by booking a demo session so our team can match a dedicated CBSE or ICSE tutor and mentor.',
  },
  {
    title: 'Activate With Your Setup Code',
    description:
      'Once enrolled, you receive an invite with your 8-character setup code to register your portal account securely.',
  },
  {
    title: 'Sign In to Your Portal',
    description:
      'Already registered? Continue straight to the Cert-Ed Portal to view today’s timetable, classes, and assignments.',
  },
]
