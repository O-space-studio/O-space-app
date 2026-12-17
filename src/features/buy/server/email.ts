import "server-only";

import nodemailer, { type Transporter } from "nodemailer";
import { z } from "zod";
import { FROM_NAME } from "../orderEmail";

/** An unset or blank setting falls back to its default. */
const blankAsUnset = (v: unknown) => (v === "" ? undefined : v);

const MailEnv = z.object({
  SMTP_HOST: z.preprocess(blankAsUnset, z.string().default("smtp.gmail.com")),
  SMTP_PORT: z.preprocess(blankAsUnset, z.coerce.number().int().default(465)),
  SMTP_USER: z.email("SMTP_USER must be the email address that sends"),
  SMTP_PASS: z.string().min(1, "SMTP_PASS is not set"),
  ORDER_CLIENT_EMAIL: z.email("ORDER_CLIENT_EMAIL must be an email address"),
});
type MailEnv = z.infer<typeof MailEnv>;

let cached: { env: MailEnv; transport: Transporter } | null = null;

/**
 * The mail settings from the environment, checked the first time they're
 * needed, so the rest of the app runs without them.
 */
function mail() {
  if (!cached) {
    const env = MailEnv.parse(process.env);
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      // Port 465 is encrypted from the start; 587 upgrades with STARTTLS,
      // and requireTLS refuses to send in plain text if the upgrade fails.
      secure: env.SMTP_PORT === 465,
      requireTLS: true,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    cached = { env, transport };
  }
  return cached;
}

/** Where new orders are sent: O.space's inbox. */
export function clientEmail() {
  return mail().env.ORDER_CLIENT_EMAIL;
}

/** Sends one email from the configured account. Throws when it can't. */
export async function sendEmail(message: {
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
}) {
  const { env, transport } = mail();
  // Gmail only sends as the signed-in account, so that's the address used.
  await transport.sendMail({
    from: { name: FROM_NAME, address: env.SMTP_USER },
    ...message,
  });
}
