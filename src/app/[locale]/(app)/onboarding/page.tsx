import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import {
  Building2,
  Users,
  Kanban,
  CheckSquare,
  UserPlus,
  ArrowRight,
  Check,
} from "lucide-react";
import { Badge, Surface } from "@/components/ui";
import { requireWorkspace } from "@/lib/auth/workspace";
import { getOnboardingProgress } from "@/lib/services/onboarding";
import { onboardingComplete, type OnboardingStepId } from "@/lib/onboarding-progress";
import { isLocale } from "@/i18n/config";

const ICONS: Record<OnboardingStepId, typeof Building2> = {
  company: Building2,
  customer: Users,
  deal: Kanban,
  task: CheckSquare,
  invite: UserPlus,
};

export default async function OnboardingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) redirect("/en");
  setRequestLocale(locale);
  const ctx = await requireWorkspace();
  const t = await getTranslations("onboarding");
  const progress = await getOnboardingProgress(ctx);
  const done = onboardingComplete(progress.steps);

  const hrefs: Record<OnboardingStepId, string> = {
    company: `/${locale}/settings#company`,
    customer: `/${locale}/customers/new`,
    deal: `/${locale}/deals/new`,
    task: `/${locale}/tasks/new`,
    invite: `/${locale}/settings`,
  };

  return (
    <div className="rise" style={{ display: "grid", gap: "1.5rem", minWidth: 0 }}>
      <div>
        <span className="kicker">{ctx.company.name}</span>
        <h1 className="page-title" style={{ marginTop: 4 }}>
          {t("title")}
        </h1>
        <p className="muted" style={{ margin: "0.45rem 0 0", fontSize: "0.98rem", maxWidth: "58ch" }}>
          {t("body")}
        </p>
        <div style={{ marginTop: "0.75rem" }}>
          <Badge tone={done ? "ok" : "default"}>
            {progress.steps.filter((s) => s.done).length}/{progress.steps.length} {t("completeCount")}
          </Badge>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gap: "1rem",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
        }}
      >
        {progress.steps.map((s, index) => {
          const Icon = ICONS[s.id];
          return (
            <Surface
              key={s.id}
              className="surface-interactive"
              style={{
                padding: "1.35rem",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "1.25rem",
                borderColor: s.done ? "rgba(16,185,129,0.45)" : undefined,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span className="kicker">
                  {String(index + 1).padStart(2, "0")}
                  {s.optional ? ` · ${t("optional")}` : ""}
                </span>
                {s.done ? <Check size={18} color="#10b981" aria-hidden /> : <Icon size={18} color="#10b981" />}
              </div>
              <div>
                <strong style={{ color: "var(--ink)" }}>{t(`steps.${s.id}`)}</strong>
                <p className="muted" style={{ margin: "0.35rem 0 0", fontSize: "0.85rem" }}>
                  {t(`hints.${s.id}`)}
                </p>
              </div>
              <Link
                href={hrefs[s.id]}
                className={`btn ${s.done ? "btn-secondary" : "btn-primary"}`}
                style={{ justifyContent: "space-between" }}
              >
                <span>{s.done ? t("review") : t("start")}</span>
                <ArrowRight size={15} />
              </Link>
            </Surface>
          );
        })}
      </div>
    </div>
  );
}
