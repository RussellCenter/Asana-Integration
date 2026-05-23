/**
 * Purpose:
 *   Main orchestration service for converting NeonCRM webhook events into Asana tasks.
 *
 * Explanation:
 *   This service coordinates the full workflow: load active Firestore rules, match
 *   the incoming NeonCRM event, reserve an idempotency key to prevent duplicates,
 *   build a sanitized Asana task, create the task through the Asana client, update
 *   idempotency status, and write operational logs to Firestore. It returns a
 *   structured summary showing created tasks, skipped rules, duplicate prevention,
 *   and failed rule executions.
 */

import crypto from 'node:crypto';
import { asanaClient } from '../clients/asanaClient.js';
import { getFirestore, FieldValue } from '../clients/firestoreClient.js';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';
import { buildAsanaTask } from './taskBuilder.js';
import { createIdempotencyKey, markIdempotencyCompleted, markIdempotencyFailed, reserveIdempotencyKey } from './idempotencyService.js';
import { loadActiveRules } from './ruleLoader.js';
import { extractEventName, matchRule } from './ruleMatcher.js';

async function writeTaskLog(entry) {
  const db = getFirestore();
  await db.collection(config.firestore.taskLogCollection).add({
    ...entry,
    createdAt: FieldValue.serverTimestamp()
  });
}

function safeRuleId(rule) {
  return rule.ruleId || rule.id || 'unknown-rule';
}

export async function processNeonEvent(event, { correlationId = crypto.randomUUID() } = {}) {
  const eventName = extractEventName(event);
  const rules = await loadActiveRules();

  const summary = {
    correlationId,
    eventName,
    activeRuleCount: rules.length,
    created: [],
    skipped: [],
    failed: [],
    duplicates: []
  };

  logger.info('Loaded active rules for NeonCRM event', {
    correlationId,
    eventName,
    activeRuleCount: rules.length
  });

  for (const rule of rules) {
    const ruleId = safeRuleId(rule);
    const match = matchRule(rule, event);

    if (!match.matched) {
      summary.skipped.push({ ruleId, reason: match.reason });
      logger.info('Rule skipped', { correlationId, ruleId, eventName, reason: match.reason });
      continue;
    }

    const idempotencyKey = createIdempotencyKey(rule, event);
    const reservation = await reserveIdempotencyKey(idempotencyKey, { ruleId, eventName, correlationId });

    if (!reservation.reserved) {
      summary.duplicates.push({ ruleId, status: reservation.status });
      logger.info('Duplicate task creation prevented', {
        correlationId,
        ruleId,
        eventName,
        idempotencyKey,
        existingStatus: reservation.status
      });
      continue;
    }

    try {
      const taskInput = buildAsanaTask(rule, event);
      const createdTask = await asanaClient.createTask(taskInput, { correlationId });

      await markIdempotencyCompleted(idempotencyKey, { asanaTaskGid: createdTask.gid });

      const createdEntry = {
        ruleId,
        asanaTaskGid: createdTask.gid,
        asanaTaskName: createdTask.name
      };

      summary.created.push(createdEntry);
      logger.info('Asana task created', { correlationId, ruleId, eventName, asanaTaskGid: createdTask.gid });

      await writeTaskLog({
        correlationId,
        eventName,
        ruleId,
        status: 'created',
        asanaTaskGid: createdTask.gid,
        idempotencyKey
      });
    } catch (error) {
      await markIdempotencyFailed(idempotencyKey, { error });
      summary.failed.push({ ruleId, error: error.message });
      logger.error('Asana task creation failed', { correlationId, ruleId, eventName, error });

      await writeTaskLog({
        correlationId,
        eventName,
        ruleId,
        status: 'failed',
        errorMessage: error.message,
        errorCode: error.code || 'UNKNOWN_ERROR',
        idempotencyKey
      });
    }
  }

  return summary;
}
