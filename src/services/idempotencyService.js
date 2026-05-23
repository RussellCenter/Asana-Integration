/**
 * Purpose:
 *   Prevents duplicate Asana task creation for repeated NeonCRM webhook deliveries.
 *
 * Explanation:
 *   This service creates a stable SHA-256 idempotency key from the rule identity and
 *   event identity, then reserves that key in Firestore inside a transaction. The
 *   transaction guarantees that duplicate webhook deliveries cannot both create the
 *   same Asana task. Completion and failure helpers update the idempotency record so
 *   operators can see whether a rule is processing, completed, failed, or skipped as
 *   a duplicate.
 */

import crypto from 'node:crypto';
import { getFirestore, FieldValue } from '../clients/firestoreClient.js';
import { config } from '../config.js';
import { extractEventId } from './ruleMatcher.js';

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(',')}}`;
}

export function createIdempotencyKey(rule, event) {
  const ruleIdentity = rule.ruleId || rule.id;
  const eventIdentity = extractEventId(event) || stableStringify(event);
  return crypto.createHash('sha256').update(`${ruleIdentity}:${eventIdentity}`).digest('hex');
}

export async function reserveIdempotencyKey(key, { ruleId, eventName, correlationId }) {
  const db = getFirestore();
  const ref = db.collection(config.firestore.idempotencyCollection).doc(key);

  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(ref);

    if (!existing.exists) {
      transaction.create(ref, {
        key,
        ruleId,
        eventName,
        correlationId,
        status: 'processing',
        attempts: 1,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      return { reserved: true, status: 'processing', attempts: 1 };
    }

    const data = existing.data();

    if (data.status === 'failed' && config.idempotency.retryFailed) {
      transaction.update(ref, {
        status: 'processing',
        attempts: FieldValue.increment(1),
        correlationId,
        updatedAt: FieldValue.serverTimestamp()
      });
      return { reserved: true, status: 'retrying_failed', attempts: (data.attempts || 1) + 1 };
    }

    return { reserved: false, status: data.status || 'unknown', attempts: data.attempts || 1 };
  });
}

export async function markIdempotencyCompleted(key, { asanaTaskGid }) {
  const db = getFirestore();
  await db.collection(config.firestore.idempotencyCollection).doc(key).set(
    {
      status: 'completed',
      asanaTaskGid,
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );
}

export async function markIdempotencyFailed(key, { error }) {
  const db = getFirestore();
  await db.collection(config.firestore.idempotencyCollection).doc(key).set(
    {
      status: 'failed',
      errorMessage: error?.message || 'Unknown error',
      errorCode: error?.code || 'UNKNOWN_ERROR',
      failedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );
}
