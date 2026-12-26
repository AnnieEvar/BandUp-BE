import { env } from '../../config/env.js';
import { GmailMailer } from './gmail-mailer.js';

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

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

export let mailer: Mailer = env.mail.gmail
  ? new GmailMailer(env.mail.gmail, { email: env.mail.fromEmail, name: env.mail.fromName })
  : new MemoryMailer(env.nodeEnv !== 'test');

export function useMailerForTests(testMailer: Mailer) {
  mailer = testMailer;
}
