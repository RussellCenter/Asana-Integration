/**
 * Purpose:
 *   Template rendering and task-text sanitization utilities.
 *
 * Explanation:
 *   This utility resolves dot-path values from webhook payloads, renders templates
 *   like {{companyName}} or {{membership.status}}, removes URLs, and detects forbidden
 *   NeonCRM/source-system references. The task builder relies on this file to keep
 *   Asana task names and descriptions clean, predictable, and compliant with the
 *   requirement that no NeonCRM links or source-object links appear in Asana.
 */

const TOKEN_PATTERN = /{{\s*([a-zA-Z0-9_.-]+)\s*}}/g;
const URL_PATTERN = /https?:\/\/\S+|www\.\S+/gi;
const FORBIDDEN_NEON_PATTERN = /neoncrm|neonone|account\s*link|stakeholder\s*link|event\s*link|custom\s*object\s*link/i;

export function getByPath(source, path) {
  if (!source || !path) return undefined;
  return String(path)
    .split('.')
    .reduce((current, key) => (current && Object.prototype.hasOwnProperty.call(current, key) ? current[key] : undefined), source);
}

export function renderTemplate(template, data) {
  if (!template) return '';
  return String(template).replace(TOKEN_PATTERN, (_match, path) => {
    const value = getByPath(data, path);
    if (value === undefined || value === null) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  });
}

export function removeUrls(value) {
  if (!value) return value;
  return String(value).replace(URL_PATTERN, '[link removed]');
}

export function containsForbiddenNeonReference(value) {
  if (!value) return false;
  return FORBIDDEN_NEON_PATTERN.test(String(value));
}

export function sanitizeTaskText(value) {
  const withoutUrls = removeUrls(value || '');
  // The app intentionally strips URLs and blocks Neon-specific references so generated tasks never link back.
  if (containsForbiddenNeonReference(withoutUrls)) {
    return withoutUrls.replace(FORBIDDEN_NEON_PATTERN, '[source reference removed]');
  }
  return withoutUrls;
}
