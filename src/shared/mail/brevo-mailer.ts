import type { MailMessage, Mailer } from './mailer.js';

const sendUrl = 'https://api.brevo.com/v3/smtp/email';

export class BrevoMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
  ) {}

  async send(message: MailMessage) {
    const response = await fetch(sendUrl, {
      method: 'POST',
      headers: { 'api-key': this.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: this.from,
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error(`Brevo answered ${response.status}: ${await response.text()}`);
    }
  }
}
