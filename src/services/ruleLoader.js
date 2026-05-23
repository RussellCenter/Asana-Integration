/**
 * Purpose:
 *   Loads active task-creation rules from Firestore.
 *
 * Explanation:
 *   This service queries the configured Firestore rules collection for documents
 *   where active == true. Each returned document becomes a runtime rule that can be
 *   matched against a NeonCRM webhook event. Storing rules in Firestore lets staff
 *   change task-routing behavior without redeploying application code.
 */

import { getFirestore } from '../clients/firestoreClient.js';
import { config } from '../config.js';

function normalizeRule(doc) {
  return {
    id: doc.id,
    ...doc.data()
  };
}

export async function loadActiveRules() {
  const db = getFirestore();
  const snapshot = await db
    .collection(config.firestore.rulesCollection)
    .where('active', '==', true)
    .get();

  return snapshot.docs.map(normalizeRule);
}
