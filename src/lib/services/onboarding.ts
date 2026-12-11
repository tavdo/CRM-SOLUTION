import { prisma } from "../db";
import { hashPassword, generateToken, hashToken } from "../crypto";
import { uniqueSlug } from "../slug";
import { DEFAULT_PIPELINE_STAGES } from "../defaults";
import { mailConfiguration, sendMail } from "../email";
import { writeAudit } from "../audit";
import { AppError } from "../errors";
import { createSession, setActiveWorkspace } from "../auth/session";
import { isDatabaseRegistrationEnabled, requirePreviewEmail } from "../release-access";
import { isBlockedDemoAccount } from "../auth/demo";
import { can } from "../permissions";
import { buildOnboardingSteps } from "../onboarding-progress";
import type { Role } from "@prisma/client";

export async function registerCompany(input: {
  companyName: string;
  adminName: string;
  email: string;
  password: string;
  locale: "en" | "ka";
  timezone?: string;
}) {
  const email = input.email.trim().toLowerCase();
  requirePreviewEmail(email);
  if (isBlockedDemoAccount(email)) throw new AppError("This email address is reserved", "RESERVED_EMAIL", 400);
  if (!isDatabaseRegistrationEnabled()) mailConfiguration();
  if (input.password.length < 8) {
    throw new AppError("Password must be at least 8 characters", "WEAK_PASSWORD");
  }
  if (!input.companyName.trim() || !input.adminName.trim()) {
    throw new AppError("Name is required", "VALIDATION");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError("Email already registered", "EMAIL_TAKEN", 409);
  }

  const passwordHash = await hashPassword(input.password);
  const slug = uniqueSlug(input.companyName, generateToken(6));

  let plan = await prisma.plan.findFirst({
    where: { code: "starter", isActive: true },
  });
  if (!plan) {
    plan = await prisma.plan.create({
      data: {
        code: "starter",
        name: "Starter",
        description: "Configurable starter plan (placeholder pricing)",
        priceMinor: 0,
        currency: "GEL",
        maxUsers: 10,
        maxCustomers: 500,
        maxDeals: 1000,
        trialDays: 14,
        sortOrder: 0,
      },
    });
  }

  const verifyToken = isDatabaseRegistrationEnabled() ? null : generateToken(32);

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        name: input.adminName.trim(),
        passwordHash,
        preferredLocale: input.locale,
      },
    });

    const company = await tx.company.create({
      data: {
        name: input.companyName.trim(),
        isVatPayer: false,
        slug,
        defaultLocale: input.locale,
        timezone: input.timezone ?? "Asia/Tbilisi",
      },
    });

    await tx.membership.create({
      data: { companyId: company.id, userId: user.id, role: "ADMIN" },
    });

    await tx.pipelineStage.createMany({
      data: DEFAULT_PIPELINE_STAGES.map((s) => ({
        companyId: company.id,
        name: input.locale === "ka" ? ["შემოსული მოთხოვნა", "ობიექტის დათვალიერება", "ხარჯთაღრიცხვა და შეთავაზება", "ხელშეკრულების განხილვა", "შეთანხმებული ხელშეკრულება", "უარყოფილი"][s.sortOrder] : s.name,
        sortOrder: s.sortOrder,
        isWon: s.isWon,
        isLost: s.isLost,
      })),
    });

    const trialEnds = new Date(Date.now() + plan!.trialDays * 24 * 60 * 60 * 1000);
    await tx.subscription.create({
      data: {
        companyId: company.id,
        planId: plan!.id,
        status: "TRIALING",
        trialEndsAt: trialEnds,
        currentPeriodStart: new Date(),
        currentPeriodEnd: trialEnds,
      },
    });

    if (verifyToken) await tx.emailVerifyToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(verifyToken),
        expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
      },
    });

    return { user, company };
  });

  await writeAudit({
    companyId: result.company.id,
    actorId: result.user.id,
    action: "company.created",
    entityType: "company",
    entityId: result.company.id,
    detail: { name: result.company.name },
  });

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  if (verifyToken) await sendMail({
    to: email,
    subject: input.locale === "ka" ? "დაადასტურე CRM Solution-ის ელფოსტა" : "Verify your CRM Solution email",
    text: input.locale === "ka" ? `მოგესალმებით CRM Solution-ში.\n\nელფოსტის დადასტურება: ${appUrl}/ka/verify-email?token=${verifyToken}\nბმული მოქმედებს 48 საათი.` : `Welcome to CRM Solution.\n\nVerify your email: ${appUrl}/${input.locale}/verify-email?token=${verifyToken}\n`,
  });

  await createSession(result.user.id);
  await setActiveWorkspace(result.company.id);

  return { userId: result.user.id, companyId: result.company.id, slug: result.company.slug };
}

export async function verifyEmail(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  const record = await prisma.emailVerifyToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError("Invalid or expired verification link", "INVALID_TOKEN");
  }
  await prisma.$transaction(async tx => {
    const claimed = await tx.emailVerifyToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new AppError("Invalid or expired verification link", "INVALID_TOKEN");
    await tx.user.update({
      where: { id: record.userId },
      data: { emailVerifiedAt: new Date() },
    });
  });
}

export async function resendVerificationEmail(userId: string, locale: "en" | "ka") {
  mailConfiguration();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.emailVerifiedAt) return;
  const token = generateToken(32);
  await prisma.emailVerifyToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000) } });
  const link = `${process.env.APP_URL || "http://localhost:3000"}/${locale}/verify-email?token=${token}`;
  await sendMail({ to: user.email, subject: locale === "ka" ? "დაადასტურე CRM Solution-ის ელფოსტა" : "Verify your CRM Solution email",
    text: locale === "ka" ? `ელფოსტის დადასტურება: ${link}\n\nბმული მოქმედებს 48 საათი.` : `Verify your email: ${link}\n\nThis link expires in 48 hours.` });
}

export async function requestPasswordReset(emailRaw: string, locale: string) {
  mailConfiguration();
  const email = emailRaw.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  // Always succeed to avoid account enumeration
  if (!user) return;

  const token = generateToken(32);
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  await sendMail({
    to: email,
    subject: locale === "ka" ? "CRM Solution-ის პაროლის აღდგენა" : "Reset your CRM Solution password",
    text: locale === "ka" ? `პაროლის აღდგენა: ${appUrl}/ka/reset-password?token=${token}\n\nბმული მოქმედებს 1 საათი. თუ აღდგენა არ მოგითხოვიათ, უგულებელყავით წერილი.` : `Reset your password: ${appUrl}/${locale}/reset-password?token=${token}\n\nThis link expires in 1 hour.`,
  });
}

export async function resetPassword(token: string, newPassword: string) {
  if (newPassword.length < 8) {
    throw new AppError("Password must be at least 8 characters", "WEAK_PASSWORD");
  }
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(token) },
  });
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError("Invalid or expired reset link", "INVALID_TOKEN");
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async tx => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) throw new AppError("Invalid or expired reset link", "INVALID_TOKEN");
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    });
    await tx.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.session.deleteMany({ where: { userId: record.userId } });
  });
}

export async function getOnboardingProgress(ctx: {
  user: { id: string };
  company: {
    id: string;
    taxId: string | null;
    address: string | null;
    phone: string | null;
    bogIban: string | null;
    tbcIban: string | null;
  };
  role: Role;
}) {
  const companyId = ctx.company.id;
  const [customerCount, dealCount, taskCount, extraMemberCount] = await Promise.all([
    prisma.customer.count({ where: { companyId, archivedAt: null } }),
    prisma.deal.count({ where: { companyId, archivedAt: null } }),
    prisma.task.count({ where: { companyId } }),
    prisma.membership.count({
      where: { companyId, userId: { not: ctx.user.id } },
    }),
  ]);
  const hasCompanyDetails = Boolean(
    ctx.company.taxId ||
      ctx.company.address ||
      ctx.company.phone ||
      ctx.company.bogIban ||
      ctx.company.tbcIban,
  );
  const steps = buildOnboardingSteps({
    hasCompanyDetails,
    customerCount,
    dealCount,
    taskCount,
    extraMemberCount,
    canInvite: can(ctx.role, "company.members"),
  });
  return { steps, customerCount, dealCount, taskCount, extraMemberCount };
}
