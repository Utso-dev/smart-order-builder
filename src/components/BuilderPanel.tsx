import type {
  CrossGroupRule,
  GroupId,
  ItemConfig,
  MenuFixture,
  OptionGroup,
  OptionId,
  StockValidationResult,
  Violation,
} from '../types/domain';
import { formatPoishaAsBdt } from '../utils/money';

interface BuilderPanelProps {
  menu: MenuFixture;
  config: ItemConfig;
  quantity: number;
  stockResult: StockValidationResult;
  violations: Violation[];
  editingItemId: string | null;
  expiredWhileEditing: boolean;
  isSubmitting: boolean;
  onChangeOptionQty: (groupId: GroupId, optionId: OptionId, delta: number) => void;
  onChangeQuantity: (quantity: number) => void;
  onSubmit: () => void;
  onCancelEdit: () => void;
  onReaddExpiredEdit: () => void;
  onResetBuilder: () => void;
}

function getEffectiveMax(
  group: OptionGroup,
  config: ItemConfig,
  rules: CrossGroupRule[],
): number {
  const selectedCounts: Record<OptionId, number> = {};
  for (const selections of Object.values(config)) {
    if (!selections) continue;
    for (const [optId, qty] of Object.entries(selections)) {
      if (qty > 0) {
        selectedCounts[optId] = (selectedCounts[optId] ?? 0) + qty;
      }
    }
  }

  let effectiveMax = group.max;
  let hasOverride = false;
  for (const rule of rules) {
    if (rule.type !== 'overrideLimit' || rule.targetGroupId !== group.id) continue;
    if ((selectedCounts[rule.triggerOptionId] ?? 0) <= 0) continue;
    if (!hasOverride || rule.newMax < effectiveMax) {
      effectiveMax = rule.newMax;
      hasOverride = true;
    }
  }

  return effectiveMax;
}

function getGroupTotal(groupSelections: Record<OptionId, number> | undefined): number {
  if (!groupSelections) return 0;
  return Object.values(groupSelections).reduce(
    (sum, qty) => sum + (qty > 0 ? qty : 0),
    0,
  );
}

export function BuilderPanel({
  menu,
  config,
  quantity,
  stockResult,
  violations,
  editingItemId,
  expiredWhileEditing,
  isSubmitting,
  onChangeOptionQty,
  onChangeQuantity,
  onSubmit,
  onCancelEdit,
  onReaddExpiredEdit,
  onResetBuilder,
}: BuilderPanelProps) {
  const isBlocked =
    violations.length > 0 || !stockResult.isAvailable || isSubmitting;

  return (
    <section
      aria-label="Menu Configurator"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {menu.productName}
          </h2>
          <p className="text-sm text-slate-500">
            Base price: {formatPoishaAsBdt(menu.basePricePoisha)} BDT
          </p>
        </div>

        <div className="flex items-center gap-2">
          {editingItemId && !expiredWhileEditing && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
              Editing Reservation
            </span>
          )}
          <button
            type="button"
            onClick={onResetBuilder}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Reset
          </button>
        </div>
      </div>

      {expiredWhileEditing && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="font-semibold">
            Your reservation expired while you were editing.
          </p>
          <p className="mt-1 text-amber-800">
            Your unsaved selections are preserved below. You can re-add this item
            as a new reservation.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isBlocked}
              onClick={onReaddExpiredEdit}
              className="rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Re-add as New Item
            </button>
            <button
              type="button"
              onClick={onCancelEdit}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              Dismiss Edit
            </button>
          </div>
        </div>
      )}

      <div className="space-y-5">
        {menu.groups.map((group) => {
          const groupSelections = config[group.id] ?? {};
          const groupTotal = getGroupTotal(groupSelections);
          const effectiveMax = getEffectiveMax(group, config, menu.rules);

          return (
            <div
              key={group.id}
              data-testid={`group-${group.id}`}
              className="rounded-lg border border-slate-200 p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-800">
                    {group.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Select {group.min}–{effectiveMax}
                    {group.step ? ` (step ${group.step})` : ''}
                    {group.maxDistinct ? ` · max ${group.maxDistinct} distinct` : ''}
                    {group.maxPerOption ? ` · max ${group.maxPerOption} each` : ''}
                  </p>
                </div>
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                  Selected: {groupTotal}
                </span>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {group.options.map((option) => {
                  const qty = groupSelections[option.id] ?? 0;
                  const maxAddable =
                    stockResult.maxAddablePerOption[option.id] ?? Infinity;
                  const isIncrementDisabled = maxAddable === 0;

                  return (
                    <div
                      key={option.id}
                      data-testid={`option-${option.id}`}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate text-sm font-medium text-slate-900">
                          {option.name}
                        </div>
                        <div className="text-xs text-slate-600">
                          {option.pricePoisha === 0
                            ? 'Free'
                            : `+${formatPoishaAsBdt(option.pricePoisha)} BDT`}
                        </div>
                        <div
                          data-testid={`remaining-${option.id}`}
                          className={`text-xs ${
                            isIncrementDisabled
                              ? 'font-medium text-rose-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {Number.isFinite(maxAddable)
                            ? `Left: ${maxAddable}`
                            : 'Left: Unlimited'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease ${option.name}`}
                          disabled={qty <= 0}
                          onClick={() => onChangeOptionQty(group.id, option.id, -1)}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          -
                        </button>
                        <span
                          data-testid={`qty-${option.id}`}
                          className="w-6 text-center text-sm font-semibold text-slate-900"
                        >
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${option.name}`}
                          disabled={isIncrementDisabled}
                          onClick={() => onChangeOptionQty(group.id, option.id, 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Violations and Stock Shortages */}
      {(violations.length > 0 || !stockResult.isAvailable) && (
        <div className="mt-5 space-y-2">
          {violations.length > 0 && (
            <div
              role="alert"
              data-testid="rule-violations"
              className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              <p className="font-semibold">Fix configuration rules:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {violations.map((v) => (
                  <li key={v.id}>{v.message}</li>
                ))}
              </ul>
            </div>
          )}

          {!stockResult.isAvailable && stockResult.shortageMessage && (
            <div
              role="alert"
              data-testid="stock-shortages"
              className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm font-medium text-orange-900"
            >
              {stockResult.shortageMessage}
            </div>
          )}
        </div>
      )}

      {/* Quantity & Primary Action */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-slate-700">Item Qty:</span>
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {[1, 2, 3].map((q) => (
              <button
                key={q}
                type="button"
                aria-label={`Set item quantity ${q}`}
                onClick={() => onChangeQuantity(q)}
                className={`rounded-md px-3 py-1 text-sm font-semibold transition ${
                  quantity === q
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {editingItemId && !expiredWhileEditing && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel Edit
            </button>
          )}
          <button
            type="button"
            disabled={isBlocked}
            onClick={editingItemId && expiredWhileEditing ? onReaddExpiredEdit : onSubmit}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
          >
            {isSubmitting
              ? 'Saving...'
              : editingItemId
                ? expiredWhileEditing
                  ? 'Re-add as New Item'
                  : 'Save Changes'
                : 'Add to Cart'}
          </button>
        </div>
      </div>
    </section>
  );
}
