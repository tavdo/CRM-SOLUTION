export type OnboardingStepId =
  | "company"
  | "customer"
  | "deal"
  | "task"
  | "invite";

export type OnboardingStep = {
  id: OnboardingStepId;
  done: boolean;
  optional: boolean;
};

export function buildOnboardingSteps(input: {
  hasCompanyDetails: boolean;
  customerCount: number;
  dealCount: number;
  taskCount: number;
  extraMemberCount: number;
  canInvite: boolean;
}): OnboardingStep[] {
  const steps: OnboardingStep[] = [
    { id: "company", done: input.hasCompanyDetails, optional: false },
    { id: "customer", done: input.customerCount > 0, optional: false },
    { id: "deal", done: input.dealCount > 0, optional: false },
    { id: "task", done: input.taskCount > 0, optional: false },
  ];
  if (input.canInvite) {
    steps.push({ id: "invite", done: input.extraMemberCount > 0, optional: true });
  }
  return steps;
}

export function onboardingComplete(steps: OnboardingStep[]): boolean {
  return steps.filter((s) => !s.optional).every((s) => s.done);
}
