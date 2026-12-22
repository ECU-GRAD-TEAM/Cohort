/** Governance settings a university starts with before an administrator saves its own. */
export const DEFAULT_AI_GOVERNANCE = Object.freeze({
  studentAssistantEnabled: true,
  examWindowLock: true,
  staffGradingHitl: true,
  adminExecutiveAiEnabled: false,
  monthlyBudgetUsd: 1200,
  disclosureText: '',
});

/** The AI settings in force: what the university saved, falling back to the defaults above. */
export function effectiveAiGovernance(saved) {
  return { ...DEFAULT_AI_GOVERNANCE, ...(saved || {}) };
}
