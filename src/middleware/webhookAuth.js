/**
 * Purpose:
 *   Authentication middleware for inbound NeonCRM webhook requests.
 *
 * Explanation:
 *   This middleware validates incoming webhook calls before any rule matching or
 *   Asana work occurs. It supports shared-secret authentication through headers or
 *   Bearer tokens, HMAC-SHA256 signature validation against the raw request body,
 *   and an intentionally guarded insecure mode for local testing only. Timing-safe
 *   comparisons are used for secrets to avoid simple timing leakage.
 */

import crypto from 'node:crypto';
import { config } from '../config.js';
import { UnauthorizedError } from '../utils/errors.js';

function timingSafeEqualString(a, b) {
  const aBuffer = Buffer.from(String(a || ''), 'utf8');
  const bBuffer = Buffer.from(String(b || ''), 'utf8');
  if (aBuffer.length !== bBuffer.length) return false;
  return crypto.timingSafeEqual(aBuffer, bBuffer);
}

function getBearerToken(req) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1] : undefined;
}

function getSharedSecret(req) {
  return req.get('x-neon-webhook-secret') || req.get('x-webhook-secret') || getBearerToken(req);
}

function normalizeSignature(signature) {
  if (!signature) return undefined;
  return String(signature).replace(/^sha256=/i, '').trim();
}

function validateHmacSignature(req) {
  const provided = normalizeSignature(req.get('x-neon-signature') || req.get('x-signature'));
  if (!provided || !req.rawBody) return false;

  const expected = crypto
    .createHmac('sha256', config.webhookAuth.secret)
    .update(req.rawBody)
    .digest('hex');

  return timingSafeEqualString(provided, expected);
}

export function webhookAuth(req, _res, next) {
  const mode = config.webhookAuth.mode;

  if (mode === 'none') {
    if (!config.webhookAuth.allowInsecureWebhooks) {
      return next(new UnauthorizedError('WEBHOOK_AUTH_MODE=none requires ALLOW_INSECURE_WEBHOOKS=true'));
    }
    return next();
  }

  if (mode === 'hmac_sha256') {
    if (!validateHmacSignature(req)) {
      return next(new UnauthorizedError('Invalid webhook HMAC signature'));
    }
    return next();
  }

  if (mode === 'shared_secret') {
    const providedSecret = getSharedSecret(req);
    if (!providedSecret || !timingSafeEqualString(providedSecret, config.webhookAuth.secret)) {
      return next(new UnauthorizedError('Missing or invalid webhook shared secret'));
    }
    return next();
  }

  return next(new UnauthorizedError(`Unsupported WEBHOOK_AUTH_MODE: ${mode}`));
}
