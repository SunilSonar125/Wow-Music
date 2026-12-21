import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { JWT_SECRET, OTP_CONFIG_PATH } from './config.mjs';

export const OTP_TTL_SECONDS = 300; // 5 minutes
export const OTP_COOLDOWN_SECONDS = 30; // 30s resend rate limit
export const OTP_MAX_ATTEMPTS = 5;

function readLocalOtpConfig() {
  try {
    if (fs.existsSync(OTP_CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(OTP_CONFIG_PATH, 'utf8')) || {};
    }
  } catch {
    // Ignore malformed file
  }
  return {};
}

export function saveLocalOtpConfig(patch = {}) {
  fs.mkdirSync(path.dirname(OTP_CONFIG_PATH), { recursive: true });
  const current = readLocalOtpConfig();
  const next = {
    resendApiKey: patch.resendApiKey !== undefined ? String(patch.resendApiKey).trim() : (current.resendApiKey || ''),
    resendFrom: patch.resendFrom !== undefined ? String(patch.resendFrom).trim() : (current.resendFrom || ''),
    twilioSid: patch.twilioSid !== undefined ? String(patch.twilioSid).trim() : (current.twilioSid || ''),
    twilioAuthToken: patch.twilioAuthToken !== undefined ? String(patch.twilioAuthToken).trim() : (current.twilioAuthToken || ''),
    twilioFromNumber: patch.twilioFromNumber !== undefined ? String(patch.twilioFromNumber).trim() : (current.twilioFromNumber || ''),
  };
  fs.writeFileSync(OTP_CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return getOtpProviderStatus();
}

export function getEffectiveOtpCredentials() {
  const local = readLocalOtpConfig();
  return {
    resendApiKey: process.env.RESEND_API_KEY || local.resendApiKey || '',
    resendFrom: process.env.RESEND_FROM || local.resendFrom || 'Wow Music <onboarding@resend.dev>',
    twilioSid: process.env.TWILIO_ACCOUNT_SID || local.twilioSid || '',
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || local.twilioAuthToken || '',
    twilioFromNumber: process.env.TWILIO_FROM_NUMBER || local.twilioFromNumber || '',
  };
}

export function getOtpProviderStatus() {
  const creds = getEffectiveOtpCredentials();
  const emailConfigured = Boolean(creds.resendApiKey);
  const smsConfigured = Boolean(creds.twilioSid && creds.twilioAuthToken && creds.twilioFromNumber);
  return {
    emailConfigured,
    smsConfigured,
    emailProvider: emailConfigured ? 'resend' : 'dev',
    smsProvider: smsConfigured ? 'twilio' : 'dev',
  };
}

/**
 * Normalize an email address or phone number (supports +91, +977, E.164, or 10-digit local numbers).
 */
export function normalizeIdentifier(raw = '', requestedChannel = '') {
  const value = String(raw || '').trim();
  if (!value) return null;

  if (requestedChannel === 'email' || (!requestedChannel && value.includes('@'))) {
    const email = value.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    return { identifier: email, channel: 'email' };
  }

  // Phone normalization: strip spaces, hyphens, parentheses
  const cleaned = value.replace(/[\s\-()]/g, '');
  if (!/^\+?\d{10,15}$/.test(cleaned)) return null;
  const phone = cleaned.startsWith('+')
    ? cleaned
    : cleaned.length === 10
      ? `+91${cleaned}` // Default to +91 for bare 10-digit numbers
      : `+${cleaned}`;
  return { identifier: phone, channel: 'phone' };
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(identifier, code) {
  return crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${identifier}:${String(code).trim()}`)
    .digest('hex');
}

export function verifyOtpHash(identifier, code, storedHash) {
  if (!storedHash || !code) return false;
  const candidate = Buffer.from(hashOtpCode(identifier, code), 'hex');
  const original = Buffer.from(storedHash, 'hex');
  if (candidate.length !== original.length) return false;
  return crypto.timingSafeEqual(candidate, original);
}

/**
 * Send OTP via real provider if env vars are configured:
 *  - Email: RESEND_API_KEY (+ optional RESEND_FROM)
 *  - Phone SMS: TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM_NUMBER
 * Otherwise falls back safely to Dev Mode (logs OTP to server console).
 */
export async function deliverOtp({ identifier, channel, code }) {
  const creds = getEffectiveOtpCredentials();

  if (channel === 'email' && creds.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: creds.resendFrom,
        to: [identifier],
        subject: `Your Wow Music OTP: ${code}`,
        html: `<div style="font-family:system-ui,sans-serif;padding:20px"><h2>Wow Music Verification Code</h2><p>Your 6-digit OTP is:</p><div style="font-size:32px;font-weight:800;letter-spacing:6px;margin:14px 0">${code}</div><p>Valid for 5 minutes. Do not share this code with anyone.</p></div>`,
      }),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.message || `Email OTP provider failed (HTTP ${res.status})`);
    }
    return { deliveryMode: 'provider', provider: 'resend' };
  }

  if (
    channel === 'phone' &&
    creds.twilioSid &&
    creds.twilioAuthToken &&
    creds.twilioFromNumber
  ) {
    const sid = creds.twilioSid;
    const auth = Buffer.from(`${sid}:${creds.twilioAuthToken}`).toString('base64');
    const body = new URLSearchParams({
      To: identifier,
      From: creds.twilioFromNumber,
      Body: `Wow Music OTP: ${code}. Valid for 5 minutes.`,
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.message || `SMS OTP provider failed (HTTP ${res.status})`);
    }
    return { deliveryMode: 'provider', provider: 'twilio' };
  }

  // Local dev mode: log OTP to server console and allow UI preview for easy testing
  console.log(`\n  🔐 [Wow Music DEV OTP] ${channel.toUpperCase()} (${identifier}) -> ${code} (valid 5 min)\n`);
  return { deliveryMode: 'dev', provider: 'console' };
}
