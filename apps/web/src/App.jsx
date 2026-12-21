import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AuthGate } from './auth/AuthGate';
import { CohortProvider, useCohort } from './context/CohortContext';
import { Header } from './components/layout/Header';
import { FloatingDock } from './components/layout/FloatingDock';
import { GlobalSearchModal } from './components/search/GlobalSearchModal';
import { PageNotice } from './components/layout/PageNotice';
import { DashboardPage } from './components/pages/DashboardPage';
import { EventsPage } from './components/pages/EventsPage';
import { CareersPage } from './components/pages/CareersPage';
import { AttendancePage } from './components/pages/AttendancePage';
import { StaffAttendancePage } from './components/pages/StaffAttendancePage';
import { SurveysPage } from './components/pages/SurveysPage';
import { LostFoundPage } from './components/pages/LostFoundPage';
import { CoursesPage } from './components/pages/CoursesPage';
import { SchedulePage } from './components/pages/SchedulePage';
import { MapPage } from './components/pages/MapPage';
import { RegistrationPage } from './components/pages/RegistrationPage';
import { GradingPage } from './components/pages/GradingPage';
import { AssistantPage } from './components/pages/AssistantPage';
import { MessagesPage } from './components/pages/MessagesPage';
import { ProfilePage } from './components/pages/ProfilePage';
import { AcademicAffairsPage } from './components/pages/AcademicAffairsPage';
import { SettingsPage } from './components/pages/SettingsPage';
import { NotificationsPage } from './components/pages/NotificationsPage';
import { SupportPage } from './components/pages/SupportPage';
import { AdminDirectoryPage } from './components/pages/AdminDirectoryPage';
import { AdminGovernancePage } from './components/pages/AdminGovernancePage';

const PAGE_MAP = {
  dashboard: DashboardPage,
  events: EventsPage,
  careers: CareersPage,
  attendance: AttendancePage,
  'staff-attendance': StaffAttendancePage,
  surveys: SurveysPage,
  'lost-found': LostFoundPage,
  courses: CoursesPage,
  schedule: SchedulePage,
  map: MapPage,
  registration: RegistrationPage,
  grading: GradingPage,
  assistant: AssistantPage,
  messages: MessagesPage,
  profile: ProfilePage,
  'academic-affairs': AcademicAffairsPage,
  settings: SettingsPage,
  notifications: NotificationsPage,
  support: SupportPage,
  'admin-directory': AdminDirectoryPage,
  'admin-governance': AdminGovernancePage,
};

function AdminCoursesPage() {
  return <AdminDirectoryPage initialTab="courses" />;
}

class PageErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Page render failed:', error, info); }
  render() {
    if (this.state.error) {
      return (
        <section className="cohort-card page-enter mx-auto max-w-2xl space-y-3 p-6" role="alert">
          <h1 className="text-xl font-bold text-[#302521]">This page could not be displayed</h1>
          <p className="text-sm text-[#6E645D]">A display error occurred while loading this page. Your data has not been changed.</p>
          <details className="text-xs text-[#6E645D]"><summary className="cursor-pointer font-semibold">Technical details</summary><pre className="mt-2 whitespace-pre-wrap break-words">{String(this.state.error?.message || this.state.error)}</pre></details>
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-[#B81104] px-4 py-2 text-sm font-bold text-white">Reload page</button>
        </section>
      );
    }
    return this.props.children;
  }
}

function CohortShell() {
  const { page, role, toastMessage, prefs } = useCohort();
  const ActivePage = role === 'Administrator' && page === 'courses'
    ? AdminCoursesPage
    : PAGE_MAP[page] || DashboardPage;

  return (
    <div
      className={`min-h-screen bg-[#FCFBF6] text-[#302521] antialiased ${
        prefs?.reduceMotion ? 'reduce-motion' : ''
      }`}
    >
      <Header />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-7xl px-4 sm:px-6 pt-5 pb-28 sm:pb-32 focus:outline-none"
      >
        <PageNotice />
        <PageErrorBoundary key={page}><ActivePage /></PageErrorBoundary>
      </main>

      <FloatingDock />
      <GlobalSearchModal />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-2xl bg-[#302521] text-[#FFFACD] px-4 py-2.5 text-xs sm:text-sm font-semibold shadow-xl border border-[#B81104]/40 max-w-[92vw]"
        >
          <CheckCircle2 className="w-4 h-4 text-[#FFFACD] shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AuthGate>
      <CohortProvider>
        <CohortShell />
      </CohortProvider>
    </AuthGate>
  );
}
