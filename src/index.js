/**
 * Purpose:
 *   Cloud Run HTTP entry point for the NeonCRM -> Asana Dynamic Task Creation App.
 *
 * Explanation:
 *   This file creates the Express server, enables JSON body parsing, captures the raw
 *   webhook body for HMAC validation, exposes the /healthz endpoint, and receives
 *   NeonCRM webhook events at POST /webhooks/neon. After the webhook request is
 *   authenticated, the request body is passed to the task creation service, which
 *   loads Firestore rules, matches the event, prevents duplicates, and creates
 *   Asana tasks. This file also owns global 404 and error handling so Cloud Run
 *   responses stay predictable and logs include correlation IDs.
 */

import crypto from 'node:crypto';
import express from 'express';
import { assertRequiredConfig, config } from './config.js';
import { webhookAuth } from './middleware/webhookAuth.js';
import { processNeonEvent } from './services/taskCreationService.js';
import { BadRequestError } from './utils/errors.js';
import { logger } from './utils/logger.js';

assertRequiredConfig();

const app = express();

app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      req.rawBody = Buffer.from(buf);
    }
  })
);

app.get('/healthz', (_req, res) => {
  res.status(200).json({ status: 'ok', service: 'neon-asana-dynamic-task-app', time: new Date().toISOString() });
});

app.post('/webhooks/neon', webhookAuth, async (req, res, next) => {
  const correlationId = req.get('x-correlation-id') || crypto.randomUUID();

  try {
    if (!req.body || typeof req.body !== 'object') {
      throw new BadRequestError('Webhook body must be a JSON object');
    }

    const summary = await processNeonEvent(req.body, { correlationId });

    const status = summary.failed.length > 0 ? 207 : 200;
    res.status(status).json({
      status: summary.failed.length > 0 ? 'partial_failure' : 'ok',
      ...summary
    });
  } catch (error) {
    next(error);
  }
});

app.use((req, res) => {
  res.status(404).json({ status: 'not_found', path: req.path });
});

app.use((error, req, res, _next) => {
  const correlationId = req.get('x-correlation-id') || crypto.randomUUID();
  const statusCode = error.statusCode || 500;

  logger.error('Request failed', {
    correlationId,
    method: req.method,
    path: req.path,
    statusCode,
    error
  });

  res.status(statusCode).json({
    status: 'error',
    correlationId,
    code: error.code || 'INTERNAL_SERVER_ERROR',
    message: error.expose ? error.message : 'Internal server error'
  });
});

app.listen(config.port, () => {
  logger.info('Service started', {
    service: 'neon-asana-dynamic-task-app',
    port: config.port,
    nodeEnv: config.nodeEnv,
    webhookAuthMode: config.webhookAuth.mode
  });
});
