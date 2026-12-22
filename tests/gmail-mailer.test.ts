import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GmailMailer, toRawEmail } from '../src/shared/mail/gmail-mailer.js';

const credentials = { clientId: 'client-id', clientSecret: 'client-secret', refreshToken: 'refresh-token' };
const sender = { email: 'bandupielts2026@gmail.com', name: 'BandUp' };
const message = { to: 'an@example.com', subject: 'Đặt lại mật khẩu BandUp', text: 'Xin chào, đây là link.', html: '<p>Xin chào</p>' };

type Call = { url: string; init: RequestInit };

function fakeGoogle(answers: { token?: Response; send?: Response } = {}) {
  const calls: Call[] = [];
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('oauth2')) return answers.token ?? Response.json({ access_token: 'access-1', expires_in: 3600 });
    return answers.send ?? Response.json({ id: 'message-1' });
  }) as typeof fetch;
  return { calls, request };
}

function decodeMime(raw: string) {
  return Buffer.from(raw, 'base64url').toString();
}

function decodeParts(mime: string) {
  return [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/g)]
    .map((match) => Buffer.from(match[1].replace(/\r\n/g, ''), 'base64').toString());
}

test('the raw email has the sender, the recipient, a UTF-8 subject and both text and HTML parts', () => {
  const mime = decodeMime(toRawEmail(sender, message));

  assert.match(mime, /^From: =\?UTF-8\?B\?QmFuZFVw\?= <bandupielts2026@gmail\.com>\r\n/);
  assert.match(mime, /\r\nTo: an@example\.com\r\n/);
  const subject = /Subject: =\?UTF-8\?B\?(.+?)\?=/.exec(mime)![1];
  assert.equal(Buffer.from(subject, 'base64').toString(), message.subject);
  assert.deepEqual(decodeParts(mime), [message.text, message.html]);
});

test('sending gets an access token from the refresh token, then calls Gmail with it', async () => {
  const google = fakeGoogle();
  await new GmailMailer(credentials, sender, google.request).send(message);

  assert.equal(google.calls.length, 2);
  const [tokenCall, sendCall] = google.calls;
  assert.equal(tokenCall.url, 'https://oauth2.googleapis.com/token');
  const form = new URLSearchParams(tokenCall.init.body as URLSearchParams);
  assert.equal(form.get('grant_type'), 'refresh_token');
  assert.equal(form.get('refresh_token'), 'refresh-token');

  assert.equal(sendCall.url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal((sendCall.init.headers as Record<string, string>).authorization, 'Bearer access-1');
  assert.match(decodeMime(JSON.parse(sendCall.init.body as string).raw), /To: an@example\.com/);
});

test('the access token is reused until it nearly expires', async () => {
  const google = fakeGoogle();
  const mailer = new GmailMailer(credentials, sender, google.request);
  await mailer.send(message);
  await mailer.send(message);

  assert.equal(google.calls.filter((call) => call.url.includes('oauth2')).length, 1);
});

test('an expired or revoked refresh token gives an error that says what to do', async () => {
  const google = fakeGoogle({ token: Response.json({ error: 'invalid_grant' }, { status: 400 }) });

  await assert.rejects(
    new GmailMailer(credentials, sender, google.request).send(message),
    /refresh token expired or was revoked.*GOOGLE_REFRESH_TOKEN/,
  );
});

test('a refused email is an error with the Gmail status', async () => {
  const google = fakeGoogle({ send: new Response('quota exceeded', { status: 429 }) });

  await assert.rejects(new GmailMailer(credentials, sender, google.request).send(message), /Gmail answered 429: quota exceeded/);
});
