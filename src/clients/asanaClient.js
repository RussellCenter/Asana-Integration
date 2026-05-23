/**
 * Purpose:
 *   Small Asana API client responsible for creating tasks.
 *
 * Explanation:
 *   This client wraps Asana's REST API call for task creation. It attaches the
 *   Asana access token from runtime configuration, sends the prepared task payload,
 *   parses JSON responses, and retries transient failures such as rate limits and
 *   5xx errors. The client does not decide what a task should contain; it only sends
 *   sanitized task input created by the task builder service.
 */

import { config } from '../config.js';
import { AppError } from '../utils/errors.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldRetry(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json();
  }
  return { raw: await response.text() };
}

export class AsanaClient {
  constructor({ accessToken = config.asana.accessToken, apiBaseUrl = config.asana.apiBaseUrl } = {}) {
    this.accessToken = accessToken;
    this.apiBaseUrl = apiBaseUrl.replace(/\/$/, '');
  }

  async createTask(taskInput, { correlationId } = {}) {
    const url = `${this.apiBaseUrl}/tasks?opt_fields=gid,name,permalink_url,created_at,assignee.name,due_on`;

    const payload = {
      data: taskInput
    };

    let lastError;

    for (let attempt = 0; attempt <= config.asana.maxRetries; attempt += 1) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': 'neon-asana-dynamic-task-app/1.0'
          },
          body: JSON.stringify(payload)
        });

        const responseBody = await parseResponse(response);

        if (response.ok) {
          return responseBody.data;
        }

        const message = responseBody?.errors?.[0]?.message || responseBody?.message || `Asana API returned ${response.status}`;
        lastError = new AppError(message, {
          statusCode: response.status,
          code: 'ASANA_API_ERROR',
          details: { responseBody, correlationId }
        });

        if (!shouldRetry(response.status) || attempt === config.asana.maxRetries) {
          throw lastError;
        }

        const retryAfterSeconds = Number.parseInt(response.headers.get('retry-after') || '', 10);
        const delay = Number.isFinite(retryAfterSeconds)
          ? retryAfterSeconds * 1000
          : config.asana.retryBaseDelayMs * 2 ** attempt;
        await sleep(delay);
      } catch (error) {
        lastError = error;
        if (attempt === config.asana.maxRetries) {
          throw error;
        }
        await sleep(config.asana.retryBaseDelayMs * 2 ** attempt);
      }
    }

    throw lastError;
  }
}

export const asanaClient = new AsanaClient();
