import 'dotenv/config';

function requireValue(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

function requireSecret(name: 'JWT_ACCESS_SECRET'): string {
  const secret = requireValue(name);

  if (secret.length < 32) {
    throw new Error(`${name} must contain at least 32 characters`);
  }

  if (
    secret.startsWith('replace-with-') ||
    secret.startsWith('change-me') ||
    secret.startsWith('your-secret')
  ) {
    throw new Error(`${name} still contains a public placeholder value`);
  }

  return secret;
}

function readPort(): number {
  const port = Number(process.env.PORT ?? 3000);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return port;
}

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
  } catch {
    return false;
  }
}

function readTrustedOrigins(nodeEnv: string, port: number): readonly string[] {
  const configuredOrigins = process.env.TRUSTED_ORIGINS?.trim();

  if (!configuredOrigins) {
    if (nodeEnv === 'production') {
      throw new Error('TRUSTED_ORIGINS is required in production');
    }

    return Object.freeze([
      `http://localhost:${port}`,
      'http://localhost:5190',
    ]);
  }

  const origins = configuredOrigins.split(',').map((value) => {
    const origin = value.trim();
    if (!isOrigin(origin)) throw new Error(`Invalid trusted origin: ${origin}`);
    return origin;
  });

  if (origins.length === 0 || origins.some((origin) => origin === '')) {
    throw new Error('TRUSTED_ORIGINS must contain at least one origin');
  }

  return Object.freeze(origins);
}

function readTrustProxy(): number {
  const value = Number(process.env.TRUST_PROXY?.trim() || 0);

  if (!Number.isInteger(value) || value < 0) {
    throw new Error('TRUST_PROXY must be a whole number of proxies (0 or more)');
  }

  return value;
}

function readCookieSameSite(): 'lax' | 'none' {
  const value = process.env.COOKIE_SAME_SITE?.trim() || 'lax';

  if (value !== 'lax' && value !== 'none') {
    throw new Error('COOKIE_SAME_SITE must be "lax" or "none"');
  }

  return value;
}

function readObjectStorage(nodeEnv: string) {
  const values = {
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID?.trim(),
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID?.trim(),
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY?.trim(),
    R2_PUBLIC_BUCKET: process.env.R2_PUBLIC_BUCKET?.trim(),
    R2_PUBLIC_URL: process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, ''),
  };
  const missing = Object.keys(values).filter((name) => !values[name as keyof typeof values]);

  if (missing.length === 5 && nodeEnv !== 'production') return null;
  if (missing.length > 0) throw new Error(`Missing ${missing.join(', ')}`);

  return {
    accountId: values.R2_ACCOUNT_ID!,
    accessKeyId: values.R2_ACCESS_KEY_ID!,
    secretAccessKey: values.R2_SECRET_ACCESS_KEY!,
    publicBucket: values.R2_PUBLIC_BUCKET!,
    publicUrl: values.R2_PUBLIC_URL!,
    privateBucket: process.env.R2_PRIVATE_BUCKET?.trim() || null,
  };
}

function readMail(nodeEnv: string) {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const fromEmail = process.env.MAIL_FROM_EMAIL?.trim();
  const appUrl = process.env.APP_URL?.trim();
  const isProduction = nodeEnv === 'production';

  if (isProduction) {
    const missing = Object.entries({ BREVO_API_KEY: apiKey, MAIL_FROM_EMAIL: fromEmail, APP_URL: appUrl })
      .filter(([, value]) => !value)
      .map(([name]) => name);
    if (missing.length > 0) throw new Error(`Missing ${missing.join(', ')}`);
  }
  if (apiKey && !fromEmail) throw new Error('MAIL_FROM_EMAIL is required when BREVO_API_KEY is set');

  const origin = appUrl || 'http://localhost:5190';
  if (!isOrigin(origin)) throw new Error('APP_URL must be an origin such as https://bandup.example (no path, no trailing slash)');

  return {
    brevoApiKey: apiKey || null,
    fromEmail: fromEmail || 'no-reply@bandup.local',
    fromName: process.env.MAIL_FROM_NAME?.trim() || 'BandUp',
    appUrl: origin,
  };
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const port = readPort();

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port,
  databaseUrl: requireValue('DATABASE_URL'),
  jwtAccessSecret: requireSecret('JWT_ACCESS_SECRET'),
  jwtIssuer: process.env.JWT_ISSUER?.trim() || 'bandup-api',
  jwtAudience: process.env.JWT_AUDIENCE?.trim() || 'bandup-web',
  trustedOrigins: readTrustedOrigins(nodeEnv, port),
  trustProxy: readTrustProxy(),
  cookieSameSite: readCookieSameSite(),
  objectStorage: readObjectStorage(nodeEnv),
  mail: readMail(nodeEnv),
});
