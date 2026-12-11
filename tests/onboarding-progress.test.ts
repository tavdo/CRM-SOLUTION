import { describe, expect, it } from "vitest";
import {
  buildOnboardingSteps,
  onboardingComplete,
} from "@/lib/onboarding-progress";

describe("onboarding checklist", () => {
  it("marks required steps incomplete until records exist", () => {
    const steps = buildOnboardingSteps({
      hasCompanyDetails: false,
      customerCount: 0,
      dealCount: 0,
      taskCount: 0,
      extraMemberCount: 0,
      canInvite: true,
    });
    expect(steps.map((s) => s.id)).toEqual([
      "company",
      "customer",
      "deal",
      "task",
      "invite",
    ]);
    expect(onboardingComplete(steps)).toBe(false);
    expect(steps.find((s) => s.id === "invite")?.optional).toBe(true);
  });

  it("is complete when required CRM steps are done even without an invite", () => {
    const steps = buildOnboardingSteps({
      hasCompanyDetails: true,
      customerCount: 1,
      dealCount: 1,
      taskCount: 1,
      extraMemberCount: 0,
      canInvite: true,
    });
    expect(onboardingComplete(steps)).toBe(true);
    expect(steps.find((s) => s.id === "invite")?.done).toBe(false);
  });

  it("hides invite when the user cannot manage members", () => {
    const steps = buildOnboardingSteps({
      hasCompanyDetails: true,
      customerCount: 1,
      dealCount: 1,
      taskCount: 1,
      extraMemberCount: 0,
      canInvite: false,
    });
    expect(steps.some((s) => s.id === "invite")).toBe(false);
    expect(onboardingComplete(steps)).toBe(true);
  });
});
