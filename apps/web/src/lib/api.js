import {
  EnrollmentsResponse,
  GradesResponse,
  MeResponse,
  ScheduleResponse,
  SectionsResponse,
  StudentGpaResponse,
  StudentOverviewResponse,
  TeachingResponse,
  TermsResponse,
} from '@cohort/contracts';

const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
const GENERIC = 'Something went wrong. Please try again.';


async function readEventStream(response, onEvent) {
  if (!response.body) throw new ApiError(response.status, 'internal', 'The assistant returned an empty stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  const dispatch = (event) => {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (!data) return;
    try { onEvent(JSON.parse(data)); } catch { /* Ignore malformed SSE payloads. */ }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const events = pending.split(/\r?\n\r?\n/);
      pending = events.pop() ?? '';
      for (const event of events) dispatch(event);
      if (done) break;
    }
    if (pending.trim()) dispatch(pending);
  } finally {
    reader.releaseLock();
  }
}

/** A failed API call, with the API's own code and message when it sent them. */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * The Cohort API, called as the signed-in user. `getToken` returns the current access token;
 * `onUnauthorized` runs on any 401, which means the session is no longer valid. Every answer is
 * checked against the shared contract, so the pages never see a shape they don't expect.
 */
export function createApi(getToken, onUnauthorized) {
  async function send(method, path, body) {
    const token = await getToken();
    try {
      return await fetch(BASE + path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'network', 'Cohort could not be reached. Check your connection and try again.');
    }
  }

  async function failure(response) {
    let json = null;
    try {
      json = await response.json();
    } catch {
      // A body that isn't JSON is handled as a generic failure.
    }
    if (response.status === 401) onUnauthorized?.();
    return new ApiError(response.status, json?.error?.code ?? 'internal', json?.error?.message ?? GENERIC);
  }

  async function request(method, path, schema, body) {
    const response = await send(method, path, body);
    if (!response.ok) throw await failure(response);
    let json = null;
    try {
      json = await response.json();
    } catch {
      // A body that isn't JSON fails the contract check below.
    }
    if (!schema) return json;
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ApiError(response.status, 'internal', 'Unexpected response from the server.');
    return parsed.data;
  }

  return {
    me: () => request('GET', '/me', MeResponse),
    terms: () => request('GET', '/terms', TermsResponse),
    sections: (termId) => request('GET', `/terms/${encodeURIComponent(termId)}/sections`, SectionsResponse),
    enrollments: () => request('GET', '/me/enrollments', EnrollmentsResponse),
    grades: () => request('GET', '/me/grades', GradesResponse),
    schedule: () => request('GET', '/me/schedule', ScheduleResponse),
    teaching: () => request('GET', '/me/teaching', TeachingResponse),
    gpa: () => request('GET', '/me/gpa', StudentGpaResponse),
    overview: () => request('GET', '/me/overview', StudentOverviewResponse),
    adminDirectory: () => request('GET', '/admin/directory'),
    search: (q, category = 'All') => request('GET', `/search?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`),
    analytics: () => request('GET', '/analytics'),
    courseMaterials: (courseCode) => request('GET', `/me/course-materials?code=${encodeURIComponent(courseCode)}`),
    updateAdminUserStatuses: (userIds, status) => request('PATCH', '/admin/users/status', null, { userIds, status }),
    adminGovernance: () => request('GET', '/admin/governance'),
    updateAdminGovernance: (governance) => request('PATCH', '/admin/governance', null, governance),
    adminAuditLog: () => request('GET', '/admin/audit-log'),
    adminEnrollments: () => request('GET', '/admin/enrollments'),
    adminEnrollmentOptions: () => request('GET', '/admin/enrollment-options'),
    adminRegistrationSetup: () => request('GET', '/admin/registration-setup'),
    updateTermRegistration: (id, changes) => request('PATCH', `/admin/terms/${encodeURIComponent(id)}`, null, changes),
    setOfferingStatus: (id, status) => request('PATCH', `/admin/offerings/${encodeURIComponent(id)}/status`, null, { status }),
    updateSectionCapacity: (id, changes) => request('PATCH', `/admin/sections/${encodeURIComponent(id)}`, null, changes),
    sectionSetupOptions: () => request('GET', '/admin/section-setup/options'),
    createSection: (offeringId, section) => request('POST', `/admin/offerings/${encodeURIComponent(offeringId)}/sections`, null, section),
    deleteSection: (id) => request('DELETE', `/admin/sections/${encodeURIComponent(id)}`),
    addSectionMeeting: (sectionId, meeting) => request('POST', `/admin/sections/${encodeURIComponent(sectionId)}/meetings`, null, meeting),
    deleteSectionMeeting: (id) => request('DELETE', `/admin/meetings/${encodeURIComponent(id)}`),
    assignSectionInstructor: (sectionId, assignment) => request('POST', `/admin/sections/${encodeURIComponent(sectionId)}/instructors`, null, assignment),
    removeSectionInstructor: (sectionId, userId) => request('DELETE', `/admin/sections/${encodeURIComponent(sectionId)}/instructors/${encodeURIComponent(userId)}`),
    reviewGradingSetup: (id, decision) => request('POST', `/admin/offerings/${encodeURIComponent(id)}/grading-review`, null, decision),
    teachingGradingSetup: (courseCode) => request('GET', `/teaching/grading-setup?code=${encodeURIComponent(courseCode)}`),
    submitGradingSetup: (offeringId) => request('POST', `/teaching/offerings/${encodeURIComponent(offeringId)}/grading-setup/submit`),
    createAdminEnrollment: (input) => request('POST', '/admin/enrollments', null, input),
    tenantSettings: () => request('GET', '/admin/tenant-settings'),
    adminSupportTickets: () => request('GET', '/admin/support-tickets'),
    mySupportTickets: () => request('GET', '/me/support-tickets'),
    myPetitions: () => request('GET', '/me/petitions'),
    createPetition: (input) => request('POST', '/me/petitions', null, input),
    adminPetitions: () => request('GET', '/admin/petitions'),
    updateAcademicPetition: (id, input) => request('PATCH', `/admin/petitions/${encodeURIComponent(id)}`, null, input),
    addAcademicPetitionNote: (id, body) => request('POST', `/admin/petitions/${encodeURIComponent(id)}/notes`, null, { body }),
    mySupportTicketComments: (id) => request('GET', `/me/support-tickets/${encodeURIComponent(id)}/comments`),
    createSupportTicket: (input) => request('POST', '/me/support-tickets', null, input),
    replySupportTicket: (id, body) => request('POST', `/me/support-tickets/${encodeURIComponent(id)}/comments`, null, { body }),
    updateSupportTicket: (id, input) => request('PATCH', `/admin/support-tickets/${encodeURIComponent(id)}`, null, input),
    addSupportTicketComment: (id, body, isInternal = true) => request('POST', `/admin/support-tickets/${encodeURIComponent(id)}/comments`, null, { body, isInternal }),
    updateTenantSettings: (input) => request('PATCH', '/admin/tenant-settings', null, input),
    updateAdminEnrollment: (id, status) => request('PATCH', `/admin/enrollments/${encodeURIComponent(id)}`, null, { status }),
    adminAcademicStructure: () => request('GET', '/admin/academic-structure'),
    adminSchedule: () => request('GET', '/admin/schedule'),
    createAdminDepartment: (input) => request('POST', '/admin/departments', null, input),
    updateAdminDepartment: (id, input) => request('PATCH', '/admin/departments/' + encodeURIComponent(id), null, input),
    createAdminCourse: (input) => request('POST', '/admin/courses', null, input),
    updateAdminCourse: (id, input) => request('PATCH', '/admin/courses/' + encodeURIComponent(id), null, input),
    createAdminFaculty: (input) => request('POST', '/admin/faculties', null, input),
    updateAdminFaculty: (id, input) => request('PATCH', '/admin/faculties/' + encodeURIComponent(id), null, input),
    adminRoles: () => request('GET', '/admin/roles'),
    assignAdminRole: (userId, roleId) => request('POST', '/admin/users/' + encodeURIComponent(userId) + '/roles', null, { roleId }),
    revokeAdminRole: (userId, assignmentId) => request('DELETE', '/admin/users/' + encodeURIComponent(userId) + '/roles/' + encodeURIComponent(assignmentId)),
    announcements: () => request('GET', '/announcements'),
    publishAnnouncement: (input) => request('POST', '/announcements', null, input),
    careerRecords: () => request('GET', '/careers/records'),
    addCareerParticipation: (id, input) => request('POST', '/careers/applications/' + encodeURIComponent(id) + '/participation', null, input),
    issueCareerCertificate: (id, input) => request('POST', '/careers/applications/' + encodeURIComponent(id) + '/certificates', null, input),
    submitCareerCertificate: (id, input) => request('POST', '/careers/applications/' + encodeURIComponent(id) + '/certificate-submissions', null, input),
    reviewCareerCertificate: (id, input) => request('PATCH', '/careers/certificates/' + encodeURIComponent(id) + '/review', null, input),
    campusMap: () => request('GET', '/campus/map'),
    emergencyAlerts: () => request('GET', '/emergency-alerts'),
    issueEmergencyAlert: (input) => request('POST', '/emergency-alerts', null, input),
    acknowledgeEmergencyAlert: (id) => request('PATCH', `/emergency-alerts/${encodeURIComponent(id)}/acknowledge`),
    lostFoundItems: () => request('GET', '/campus/lost-found'),
    createLostFoundItem: (input) => request('POST', '/campus/lost-found', null, input),
    updateLostFoundStatus: (id, status) => request('PATCH', `/campus/lost-found/${encodeURIComponent(id)}/status`, null, { status }),
    lostFoundClaims: (id) => request('GET', `/campus/lost-found/${encodeURIComponent(id)}/claims`),
    createLostFoundClaim: (id, message) => request('POST', `/campus/lost-found/${encodeURIComponent(id)}/claims`, null, { message }),
    updateLostFoundClaim: (id, claimId, status) => request('PATCH', `/campus/lost-found/${encodeURIComponent(id)}/claims/${encodeURIComponent(claimId)}`, null, { status }),
    communicationChannels: () => request('GET', '/communication/channels'),
    communicationPeople: () => request('GET', '/communication/people'),
    communicationGroupPeople: () => request('GET', '/communication/group-people'),
    startDirectChannel: (userId) => request('POST', `/communication/direct/${encodeURIComponent(userId)}`),
    communicationMessages: (channelId, options = {}) => {
      const params = new URLSearchParams();
      if (options.before) params.set('before', options.before);
      if (options.search) params.set('search', options.search);
      if (options.limit) params.set('limit', String(options.limit));
      const query = params.toString();
      return request('GET', `/communication/channels/${encodeURIComponent(channelId)}/messages${query ? `?${query}` : ''}`);
    },
    sendCommunicationMessage: (channelId, input) => request('POST', `/communication/channels/${encodeURIComponent(channelId)}/messages`, null, input),
    addCommunicationMessageReaction: (messageId, emoji) => request('POST', `/communication/messages/${encodeURIComponent(messageId)}/reactions`, null, { emoji }),
    removeCommunicationMessageReaction: (messageId, emoji) => request('DELETE', `/communication/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}`),
    reportCommunicationMessage: (messageId, input) => request('POST', `/communication/messages/${encodeURIComponent(messageId)}/reports`, null, input),
    communicationReports: () => request('GET', '/communication/reports'),
    resolveCommunicationReport: (reportId, input) => request('PATCH', `/communication/reports/${encodeURIComponent(reportId)}`, null, input),
    createCommunicationGroup: (input) => request('POST', '/communication/groups', null, input),
    communicationGroupMembers: (channelId) => request('GET', `/communication/groups/${encodeURIComponent(channelId)}/members`),
    setCommunicationGroupNotifications: (channelId, mutedUntil) => request('PATCH', `/communication/groups/${encodeURIComponent(channelId)}/notifications`, null, { mutedUntil }),
    setCommunicationGroupPinned: (channelId, messageId) => request('PATCH', `/communication/groups/${encodeURIComponent(channelId)}/pinned`, null, { messageId }),
    notificationPreferences: () => request('GET', '/communication/notification-preferences'),
    updateNotificationPreferences: (preferences) => request('PATCH', '/communication/notification-preferences', null, { preferences }),
    communicationNotifications: () => request('GET', '/communication/notifications'),
    markCommunicationNotificationRead: (id) => request('PATCH', `/communication/notifications/${encodeURIComponent(id)}/read`),
    markAllCommunicationNotificationsRead: () => request('PATCH', '/communication/notifications/read-all'),
    addCommunicationGroupMember: (channelId, userId) => request('POST', `/communication/groups/${encodeURIComponent(channelId)}/members`, null, { userId }),
    removeCommunicationGroupMember: (channelId, userId) => request('DELETE', `/communication/groups/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}`),
    setCommunicationGroupPosting: (channelId, userId, blocked) => request('PATCH', `/communication/groups/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}/posting`, null, { blocked }),
    setCommunicationGroupRole: (channelId, userId, role) => request('PATCH', `/communication/groups/${encodeURIComponent(channelId)}/members/${encodeURIComponent(userId)}/role`, null, { role }),

    // The assistant keeps each person's conversations on the server.
    createConversation: () => request('POST', '/student-ai/conversations'),
    conversations: () => request('GET', '/student-ai/conversations'),
    conversation: (id) => request('GET', `/student-ai/conversations/${encodeURIComponent(id)}`),
    deleteConversation: (id) => request('DELETE', `/student-ai/conversations/${encodeURIComponent(id)}`),
    studyNotes: (input) => request('POST', '/student-ai/study-notes', null, input),
    flashcardDecks: () => request('GET', '/student-ai/flashcard-decks'),
    flashcardDeck: (id) => request('GET', `/student-ai/flashcard-decks/${encodeURIComponent(id)}`),
    generateFlashcardDeck: (input) => request('POST', '/student-ai/flashcard-decks', null, input),
    reviewFlashcard: (id, state) => request('PATCH', `/student-ai/flashcards/${encodeURIComponent(id)}/review`, null, { state }),
    deleteFlashcardDeck: (id) => request('DELETE', `/student-ai/flashcard-decks/${encodeURIComponent(id)}`),
    practiceQuizzes: () => request('GET', '/student-ai/practice-quizzes'),
    practiceQuiz: (id) => request('GET', `/student-ai/practice-quizzes/${encodeURIComponent(id)}`),
    generatePracticeQuiz: (input) => request('POST', '/student-ai/practice-quizzes', null, input),
    submitPracticeQuiz: (id, answers) => request('POST', `/student-ai/practice-quizzes/${encodeURIComponent(id)}/attempts`, null, { answers }),
    deletePracticeQuiz: (id) => request('DELETE', `/student-ai/practice-quizzes/${encodeURIComponent(id)}`),
    /** One turn: { conversationId?, message, language }. Answers with the reply and its conversationId. */
    chat: (input) => request('POST', '/student-ai/chat', null, input),
    teachingStaffChat: (input) => request('POST', '/teaching-staff-ai/chat', null, input),
    teachingStaffGradeSuggestion: (submissionId) => request('POST', `/teaching-staff-ai/submissions/${encodeURIComponent(submissionId)}/grade-suggestion`, null, {}),
    decideTeachingGradeSuggestion: (id, status) => request('PATCH', `/teaching-staff-ai/grade-suggestions/${encodeURIComponent(id)}`, null, { status }),
    teachingSubmissions: () => request('GET', '/teaching/submissions'),
    teachingAssessments: () => request('GET', '/teaching/assessments'),
    studentAssessments: () => request('GET', '/me/assessments'),
    startStudentAssessment: (id) => request('POST', `/me/assessments/${encodeURIComponent(id)}/attempts`),
    studentAssessmentAttempt: (id) => request('GET', `/me/assessment-attempts/${encodeURIComponent(id)}`),
    studentAssessmentFeedback: (input) => request('POST', '/me/assessment-feedback', null, input),
    saveStudentAssessmentAnswer: (id, answerId, input) => request('PATCH', `/me/assessment-attempts/${encodeURIComponent(id)}/answers/${encodeURIComponent(answerId)}`, null, input),
    submitStudentAssessment: (id) => request('POST', `/me/assessment-attempts/${encodeURIComponent(id)}/submit`),
    createTeachingAssessment: (input) => request('POST', '/teaching/assessments', null, input),
    updateTeachingAssessment: (id, input) => request('PATCH', `/teaching/assessments/${encodeURIComponent(id)}`, null, input),
    setTeachingAssessmentStatus: (id, status) => request('PATCH', `/teaching/assessments/${encodeURIComponent(id)}/status`, null, { status }),
    teachingAssessmentDraftGrades: (id) => request('GET', `/teaching/assessments/${encodeURIComponent(id)}/draft-grades`),
    releaseTeachingAssessmentGrades: (id, input = {}) => request('POST', `/teaching/assessments/${encodeURIComponent(id)}/release-grades`, null, input),
    addTeachingAssessmentQuestion: (id, input) => request('POST', `/teaching/assessments/${encodeURIComponent(id)}/questions`, null, input),
    saveTeachingDraftGrade: (submissionId, input) => request('POST', `/teaching/submissions/${encodeURIComponent(submissionId)}/grade-draft`, null, input),
    publishTeachingGrade: (gradeEntryId) => request('PATCH', `/teaching/grade-entries/${encodeURIComponent(gradeEntryId)}/publish`),
    teachingStaffPerformanceAnalysis: (input = {}) => request('POST', '/teaching-staff-ai/performance-analysis', null, input),
    teachingStaffSections: () => request('GET', '/teaching-staff-ai/sections'),
    teachingStaffPreparations: () => request('GET', '/teaching-staff-ai/teaching-preparations'),
    teachingStaffUpdatePreparation: (id, input) => request('PATCH', `/teaching-staff-ai/teaching-preparations/${encodeURIComponent(id)}`, null, input),
    teachingStaffPreparation: (input) => request('POST', '/teaching-staff-ai/teaching-preparation', null, input),
    teachingStaffFrequentQuestions: (input) => request('POST', '/teaching-staff-ai/frequent-questions', null, input),
    teachingStaffGenerateModelAnswers: (input) => request('POST', '/teaching-staff-ai/model-answers/generate', null, input),
    teachingStaffUpdateModelAnswer: (id, body) => request('PATCH', `/teaching-staff-ai/model-answers/${encodeURIComponent(id)}`, null, { body }),
    async teachingStaffChatStream(input, onEvent) {
      const response = await send('POST', '/teaching-staff-ai/chat/stream', input);
      if (!response.ok) throw await failure(response);
      await readEventStream(response, onEvent);
    },

    /**
     * One turn, streamed. `onEvent` gets each event as it arrives: { type: 'conversation',
     * conversationId } first, then { type: 'delta', text } pieces and finally { type: 'done', ... }
     * or { type: 'error', message }.
     */
    async chatStream(input, onEvent) {
      const response = await send('POST', '/student-ai/chat/stream', input);
      if (!response.ok) throw await failure(response);
      await readEventStream(response, onEvent);
    },
  };
}
