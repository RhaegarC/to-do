import type { Env } from "../types";
import { buildInviteEmail } from "./template";

export type InviteEmailInput = {
  to: string;
  listName: string;
  inviterName: string;
  inviteUrl: string;
};

export type EmailSendResult =
  | { ok: true }
  | { ok: false; error: "not_configured" | "provider_error" };

export interface EmailProvider {
  sendInvite(input: InviteEmailInput): Promise<EmailSendResult>;
}

class ResendProvider implements EmailProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async sendInvite(input: InviteEmailInput): Promise<EmailSendResult> {
    const email = buildInviteEmail(input);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: this.from,
            to: [input.to],
            subject: email.subject,
            text: email.text,
            html: email.html,
          }),
        });

        if (response.ok) {
          return { ok: true };
        }
      } catch {
        // Retry the provider request below.
      }

      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }

    return { ok: false, error: "provider_error" };
  }
}

export function getEmailProvider(env: Env): EmailProvider {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) {
    return {
      sendInvite: async () => ({ ok: false, error: "not_configured" }),
    };
  }

  return new ResendProvider(env.RESEND_API_KEY, env.RESEND_FROM_EMAIL);
}
