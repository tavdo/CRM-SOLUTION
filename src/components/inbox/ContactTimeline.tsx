import Link from "next/link";
import { requireWorkspace } from "@/lib/auth/workspace";
import { listContactTimeline } from "@/lib/services/inbox";

export async function ContactTimeline({
  locale,
  contactId,
  customerId,
  leadId,
}: {
  locale: string;
  contactId?: string;
  customerId?: string;
  leadId?: string;
}) {
  const empty = (
    <p className="muted">
      {locale === "ka" ? "ხილული შეტყობინებები ჯერ არ არის." : "No visible messages yet."}
    </p>
  );

  try {
    const ctx = await requireWorkspace();
    if (ctx.role === "EMPLOYEE") return empty;
    const messages = await listContactTimeline(ctx, { contactId, customerId, leadId });
    if (messages.length === 0) return empty;

    return (
      <div className="inbox-timeline">
        {messages.map((message) => (
          <article key={message.id}>
            <div className="construction-row">
              <strong>
                {message.conversation.channel.name} · {message.direction === "IN" ? "←" : "→"}
              </strong>
              <small className="muted">
                {new Date(message.createdAt).toLocaleString(locale)} · {message.status}
              </small>
            </div>
            <p>{message.text || message.type}</p>
            {message.attachments.map((attachment) => (
              <p key={attachment.id}>
                {attachment.status === "READY" ? (
                  <a href={`/api/inbox/attachments/${attachment.id}`}>{attachment.name} ↗</a>
                ) : (
                  `${attachment.name} · ${attachment.status}`
                )}
              </p>
            ))}
            <Link className="btn btn-secondary" href={`/${locale}/inbox?conversation=${message.conversationId}`}>
              {locale === "ka" ? "საუბრის გახსნა" : "Open conversation"}
            </Link>
          </article>
        ))}
      </div>
    );
  } catch (error) {
    console.error("[contact-timeline]", error instanceof Error ? error.message : error);
    return empty;
  }
}
