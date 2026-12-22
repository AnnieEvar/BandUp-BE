import type { MailMessage, Mailer } from './mailer.js';

type GmailCredentials = { clientId: string; clientSecret: string; refreshToken: string };
type Sender = { email: string; name: string };

const tokenUrl = 'https://oauth2.googleapis.com/token';
const sendUrl = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const timeout = () => AbortSignal.timeout(10_000);

const encodeHeader = (text: string) => `=?UTF-8?B?${Buffer.from(text).toString('base64')}?=`;
const base64Lines = (text: string) => Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n');

export function toRawEmail(from: Sender, message: MailMessage, boundary = 'bandup-alternative') {
  const mime = [
    `From: ${encodeHeader(from.name)} <${from.email}>`,
    `To: ${message.to}`,
    `Subject: ${encodeHeader(message.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(message.html),
    `--${boundary}--`,
  ].join('\r\n');

  return Buffer.from(mime).toString('base64url');
}

export class GmailMailer implements Mailer {
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly credentials: GmailCredentials,
    private readonly from: Sender,
    private readonly request: typeof fetch = fetch,
  ) {}

  async send(message: MailMessage) {
    const response = await this.request(sendUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${await this.currentAccessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw: toRawEmail(this.from, message) }),
      signal: timeout(),
    });

    if (!response.ok) throw new Error(`Gmail answered ${response.status}: ${await response.text()}`);
  }

  private async currentAccessToken() {
    const stillValid = this.accessToken !== null && this.accessToken.expiresAt > Date.now() + 60_000;
    if (stillValid) return this.accessToken!.value;

    const response = await this.request(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        refresh_token: this.credentials.refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: timeout(),
    });

    if (!response.ok) {
      const body = await response.text();
      const expired = body.includes('invalid_grant');
      throw new Error(expired
        ? 'Gmail refresh token expired or was revoked: get a new one in the OAuth Playground and update GOOGLE_REFRESH_TOKEN'
        : `Google token request answered ${response.status}: ${body}`);
    }

    const token = await response.json() as { access_token: string; expires_in: number };
    this.accessToken = { value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
    return token.access_token;
  }
}
