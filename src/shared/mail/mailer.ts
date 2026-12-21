import { env } from '../../config/env.js';
import { BrevoMailer } from './brevo-mailer.js';

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];

  constructor(private readonly printToConsole = false) {}

  send(message: MailMessage) {
    this.sent.push(message);
    if (this.printToConsole) console.log(`[mail] to ${message.to}: ${message.subject}\n${message.text}`);
    return Promise.resolve();
  }
}

export let mailer: Mailer = env.mail.brevoApiKey
  ? new BrevoMailer(env.mail.brevoApiKey, { email: env.mail.fromEmail, name: env.mail.fromName })
  : new MemoryMailer(env.nodeEnv !== 'test');

export function useMailerForTests(testMailer: Mailer) {
  mailer = testMailer;
}
