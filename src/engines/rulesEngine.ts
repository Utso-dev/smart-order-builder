import type {
  CrossGroupRule,
  GroupId,
  ItemConfig,
  OptionGroup,
  OptionId,
  Violation,
} from '../types/domain';

function buildOptionNameMap(groups: OptionGroup[]): Record<OptionId, string> {
  const optionNames: Record<OptionId, string> = {};

  for (const group of groups) {
    for (const option of group.options) {
      optionNames[option.id] = option.name;
    }
  }

  return optionNames;
}

function getSelectedCounts(config: ItemConfig): Record<OptionId, number> {
  const selectedCounts: Record<OptionId, number> = {};

  for (const groupSelections of Object.values(config)) {
    if (!groupSelections) continue;
    for (const [optionId, qty] of Object.entries(groupSelections)) {
      if (qty > 0) {
        selectedCounts[optionId] = (selectedCounts[optionId] ?? 0) + qty;
      }
    }
  }

  return selectedCounts;
}

function getOverrideMaxByGroup(
  rules: CrossGroupRule[],
  selectedCounts: Record<OptionId, number>,
): Record<GroupId, { ruleId: string; newMax: number; triggerOptionId: OptionId }> {
  const overrides: Record<
    GroupId,
    { ruleId: string; newMax: number; triggerOptionId: OptionId }
  > = {};

  for (const rule of rules) {
    if (rule.type !== 'overrideLimit') continue;
    if ((selectedCounts[rule.triggerOptionId] ?? 0) <= 0) continue;

    const existing = overrides[rule.targetGroupId];
    if (!existing || rule.newMax < existing.newMax) {
      overrides[rule.targetGroupId] = {
        ruleId: rule.id,
        newMax: rule.newMax,
        triggerOptionId: rule.triggerOptionId,
      };
    }
  }

  return overrides;
}

/**
 * Evaluates all group constraints and cross-group rules for a configuration,
 * returning every violation rather than stopping at the first error.
 */
export function validate(
  config: ItemConfig,
  groups: OptionGroup[],
  rules: CrossGroupRule[],
): Violation[] {
  const violations: Violation[] = [];
  const optionNames = buildOptionNameMap(groups);
  const selectedCounts = getSelectedCounts(config);
  const overridesByGroup = getOverrideMaxByGroup(rules, selectedCounts);

  const labelOf = (optionId: OptionId): string => optionNames[optionId] ?? optionId;

  for (const group of groups) {
    const groupSelections = config[group.id] ?? {};
    let totalUnits = 0;
    let distinctCount = 0;

    for (const [optionId, rawQty] of Object.entries(groupSelections)) {
      if (rawQty < 0) {
        violations.push({
          id: `group-${group.id}-negative-${optionId}`,
          message: `${labelOf(optionId)} in ${group.name} cannot have a negative quantity.`,
        });
        continue;
      }
      if (rawQty === 0) continue;

      totalUnits += rawQty;
      distinctCount += 1;

      if (group.maxPerOption !== undefined && rawQty > group.maxPerOption) {
        violations.push({
          id: `group-${group.id}-maxPerOption-${optionId}`,
          message: `${labelOf(optionId)} in ${group.name} allows at most ${group.maxPerOption} unit(s) (currently ${rawQty}).`,
        });
      }
    }

    if (totalUnits < group.min) {
      violations.push({
        id: `group-${group.id}-min`,
        message: `${group.name} requires at least ${group.min} selection(s) (currently ${totalUnits}).`,
      });
    }

    const activeOverride = overridesByGroup[group.id];
    const effectiveMax = activeOverride ? activeOverride.newMax : group.max;
    if (totalUnits > effectiveMax) {
      violations.push(
        activeOverride
          ? {
              id: activeOverride.ruleId,
              message: `${group.name} allows at most ${effectiveMax} selection(s) when ${labelOf(activeOverride.triggerOptionId)} is selected (currently ${totalUnits}).`,
            }
          : {
              id: `group-${group.id}-max`,
              message: `${group.name} allows at most ${effectiveMax} selection(s) (currently ${totalUnits}).`,
            },
      );
    }

    if (group.step !== undefined && group.step > 0 && totalUnits % group.step !== 0) {
      violations.push({
        id: `group-${group.id}-step`,
        message: `${group.name} total (${totalUnits}) must be a multiple of ${group.step}.`,
      });
    }

    if (group.maxDistinct !== undefined && distinctCount > group.maxDistinct) {
      violations.push({
        id: `group-${group.id}-maxDistinct`,
        message: `${group.name} allows at most ${group.maxDistinct} distinct option(s) (currently ${distinctCount}).`,
      });
    }
  }

  for (const rule of rules) {
    if (rule.type === 'overrideLimit') continue;
    if ((selectedCounts[rule.optionId] ?? 0) <= 0) continue;

    if (rule.type === 'requires') {
      const hasRequired = rule.requiredAnyOf.some(
        (reqId) => (selectedCounts[reqId] ?? 0) > 0,
      );
      if (!hasRequired) {
        const requiredLabels = rule.requiredAnyOf.map(labelOf).join(' or ');
        violations.push({
          id: rule.id,
          message: `${labelOf(rule.optionId)} requires ${requiredLabels}.`,
        });
      }
    } else if (rule.type === 'excludes') {
      const conflictingIds = rule.excludedOptionIds.filter(
        (excludedId) => (selectedCounts[excludedId] ?? 0) > 0,
      );
      if (conflictingIds.length > 0) {
        const conflictLabels = conflictingIds.map(labelOf).join(', ');
        violations.push({
          id: rule.id,
          message: `${labelOf(rule.optionId)} cannot be combined with ${conflictLabels}.`,
        });
      }
    }
  }

  return violations;
}
