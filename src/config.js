/**
 * Purpose:
 *   Central runtime configuration for the NeonCRM -> Asana integration.
 *
 * Explanation:
 *   This file reads environment variables injected into Cloud Run, including values
 *   sourced from Google Secret Manager. It normalizes booleans and integers, defines
 *   Firestore collection names, controls webhook authentication mode, and verifies
 *   that required runtime secrets are present before the server starts. Keeping this
 *   configuration in one file prevents hidden environment-variable dependencies
 *   from spreading across the codebase.
 */

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['true', '1', 'yes', 'y'].includes(String(value).toLowerCase());
};

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: toInt(process.env.PORT, 8080),
  googleCloudProject: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT || process.env.PROJECT_ID,

  asana: {
    accessToken: process.env.ASANA_ACCESS_TOKEN,
    apiBaseUrl: process.env.ASANA_API_BASE_URL || 'https://app.asana.com/api/1.0',
    maxRetries: toInt(process.env.ASANA_MAX_RETRIES, 3),
    retryBaseDelayMs: toInt(process.env.ASANA_RETRY_BASE_DELAY_MS, 500)
  },

  firestore: {
    rulesCollection: process.env.FIRESTORE_RULES_COLLECTION || 'neon_asana_task_rules',
    idempotencyCollection: process.env.IDEMPOTENCY_COLLECTION || 'neon_asana_idempotency',
    taskLogCollection: process.env.TASK_LOG_COLLECTION || 'neon_asana_task_logs'
  },

  webhookAuth: {
    mode: process.env.WEBHOOK_AUTH_MODE || 'shared_secret',
    secret: process.env.NEON_WEBHOOK_SECRET,
    allowInsecureWebhooks: toBool(process.env.ALLOW_INSECURE_WEBHOOKS, false)
  },

  idempotency: {
    retryFailed: toBool(process.env.RETRY_FAILED_IDEMPOTENCY, true)
  }
});

export function assertRequiredConfig() {
  const missing = [];

  if (!config.asana.accessToken) missing.push('ASANA_ACCESS_TOKEN');

  if (config.webhookAuth.mode !== 'none' && !config.webhookAuth.secret) {
    missing.push('NEON_WEBHOOK_SECRET');
  }

  if (config.webhookAuth.mode === 'none' && !config.webhookAuth.allowInsecureWebhooks) {
    missing.push('ALLOW_INSECURE_WEBHOOKS=true is required when WEBHOOK_AUTH_MODE=none');
  }

  if (missing.length > 0) {
    throw new Error(`Missing required runtime configuration: ${missing.join(', ')}`);
  }
}
