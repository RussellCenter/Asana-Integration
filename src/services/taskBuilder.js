/**
 * Purpose:
 *   Builds sanitized Asana task payloads from a matched rule and NeonCRM event data.
 *
 * Explanation:
 *   This service renders rule-defined task name and description templates, chooses
 *   an assignee using fixed, rule-based, project-default, or future Neon-field-based
 *   assignment strategies, applies due-date offsets, and places the task into the
 *   configured Asana project/section. It enforces the core security constraint by
 *   rejecting or sanitizing task output that contains NeonCRM URLs or source-system
 *   link references before anything is sent to Asana.
 */

import { BadRequestError } from '../utils/errors.js';
import { getByPath, renderTemplate, sanitizeTaskText, containsForbiddenNeonReference } from '../utils/templateRenderer.js';
import { evaluateConditions } from './ruleMatcher.js';

function addDaysToToday(offsetDays = 0) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + Number(offsetDays || 0));
  return date.toISOString().slice(0, 10);
}

function selectAssignee(rule, event) {
  const asana = rule.asana || {};

  switch (asana.assigneeStrategy || 'project_default') {
    case 'fixed':
      return asana.assignee || undefined;

    case 'rule_based': {
      const assignmentRule = (asana.assignmentRules || []).find((candidate) => evaluateConditions(candidate.conditions, event));
      return assignmentRule?.assignee || undefined;
    }

    case 'neon_field':
      // Future-facing support: if a trusted Neon field already contains an Asana user GID or email, use it.
      // Keep this disabled in rules until the source field is validated and governed.
      return asana.assigneeField ? getByPath(event, asana.assigneeField) : undefined;

    case 'project_default':
    default:
      return undefined;
  }
}

function assertNoForbiddenOutput(task) {
  const valuesToCheck = [task.name, task.notes];
  const hasForbiddenReference = valuesToCheck.some((value) => containsForbiddenNeonReference(value));

  if (hasForbiddenReference) {
    throw new BadRequestError('Generated Asana task contains a forbidden NeonCRM reference');
  }
}

export function buildAsanaTask(rule, event) {
  const asana = rule.asana || {};

  if (!asana.projectId && !asana.workspaceId) {
    throw new BadRequestError(`Rule ${rule.ruleId || rule.id} must include asana.projectId or asana.workspaceId`);
  }

  const name = sanitizeTaskText(renderTemplate(asana.taskNameTemplate || 'NeonCRM-triggered task', event)).trim();
  const notes = sanitizeTaskText(renderTemplate(asana.taskDescriptionTemplate || '', event)).trim();
  const assignee = selectAssignee(rule, event);

  const task = {
    name: name || 'NeonCRM-triggered task',
    notes,
    workspace: asana.workspaceId,
    due_on: asana.dueDateOffsetDays === undefined ? undefined : addDaysToToday(asana.dueDateOffsetDays)
  };

  if (assignee) task.assignee = assignee;

  if (asana.projectId && asana.sectionId) {
    task.memberships = [{ project: asana.projectId, section: asana.sectionId }];
  } else if (asana.projectId) {
    task.projects = [asana.projectId];
  }

  Object.keys(task).forEach((key) => task[key] === undefined && delete task[key]);

  assertNoForbiddenOutput(task);

  return task;
}
