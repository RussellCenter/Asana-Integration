/**
 * Purpose:
 *   Determines whether a NeonCRM webhook event satisfies a configured task rule.
 *
 * Explanation:
 *   This service extracts an event name and event identifier from several possible
 *   NeonCRM payload shapes, then evaluates each rule's trigger type, event name,
 *   and conditions. Conditions support common operators such as equals, exists,
 *   contains, numeric comparisons, in/not_in, and regex. The matcher returns both
 *   a matched flag and a reason so skipped rules can be logged clearly.
 */

import { getByPath } from '../utils/templateRenderer.js';

export function extractEventName(event) {
  return (
    event?.neonEventName ||
    event?.eventName ||
    event?.event ||
    event?.type ||
    event?.action ||
    event?.data?.eventName ||
    event?.payload?.eventName ||
    event?.meta?.eventName
  );
}

export function extractEventId(event) {
  return (
    event?.eventId ||
    event?.id ||
    event?.webhookId ||
    event?.data?.id ||
    event?.payload?.id ||
    event?.meta?.eventId ||
    event?.meta?.id
  );
}

function isEmpty(value) {
  return value === undefined || value === null || value === '';
}

function compareValues(actual, operator, expected) {
  switch (operator) {
    case 'equals':
      return actual === expected;
    case 'not_equals':
      return actual !== expected;
    case 'equals_ci':
      return String(actual || '').toLowerCase() === String(expected || '').toLowerCase();
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'not_in':
      return Array.isArray(expected) && !expected.includes(actual);
    case 'exists':
      return !isEmpty(actual);
    case 'not_exists':
      return isEmpty(actual);
    case 'contains':
      if (Array.isArray(actual)) return actual.includes(expected);
      return String(actual || '').includes(String(expected));
    case 'greater_than':
      return Number(actual) > Number(expected);
    case 'greater_than_or_equal':
      return Number(actual) >= Number(expected);
    case 'less_than':
      return Number(actual) < Number(expected);
    case 'less_than_or_equal':
      return Number(actual) <= Number(expected);
    case 'regex':
      return new RegExp(String(expected)).test(String(actual || ''));
    default:
      return false;
  }
}

export function evaluateConditions(conditions = [], event = {}) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;

  return conditions.every((condition) => {
    const actual = getByPath(event, condition.field);
    return compareValues(actual, condition.operator || 'equals', condition.value);
  });
}

export function matchRule(rule, event) {
  const eventName = extractEventName(event);

  if (!rule.active) return { matched: false, reason: 'inactive_rule' };

  if (rule.triggerType && rule.triggerType !== 'neon_webhook_event') {
    return { matched: false, reason: 'unsupported_trigger_type' };
  }

  if (rule.neonEventName && rule.neonEventName !== eventName) {
    return { matched: false, reason: 'event_name_mismatch', eventName };
  }

  if (!evaluateConditions(rule.conditions, event)) {
    return { matched: false, reason: 'conditions_not_met', eventName };
  }

  return { matched: true, eventName };
}
