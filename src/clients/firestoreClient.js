/**
 * Purpose:
 *   Shared Google Firestore client factory for rules, logs, and idempotency records.
 *
 * Explanation:
 *   This file lazily initializes one Firestore client using the Cloud Run runtime
 *   service account and configured GCP project. Services import this client to read
 *   active task rules, reserve duplicate-prevention records, and write task activity
 *   logs. FieldValue is re-exported so server timestamps and atomic increments are
 *   used consistently across Firestore writes.
 */

import { Firestore, FieldValue } from '@google-cloud/firestore';
import { config } from '../config.js';

let firestore;

export function getFirestore() {
  if (!firestore) {
    firestore = new Firestore({
      projectId: config.googleCloudProject
    });
  }
  return firestore;
}

export { FieldValue };
