import { useState } from 'react';
import type {
  CrossGroupRule,
  GroupId,
  ItemConfig,
  MenuFixture,
  OptionGroup,
  OptionId,
  StockValidationResult,
} from '../types/domain';
import { formatPoishaAsBdt } from '../utils/money';

interface BuilderPanelProps {
  menu: MenuFixture;
  config: ItemConfig;
  quantity: number;
  stockResult: StockValidationResult;
  editingItemId: string | null;
  expiredWhileEditing: boolean;
  onChangeOptionQty: (groupId: GroupId, optionId: OptionId, delta: number) => void;
  onChangeQuantity: (quantity: number) => void;
  onResetBuilder: () => void;
}

function getEffectiveMax(
  group: OptionGroup,
  config: ItemConfig,
  rules: CrossGroupRule[],
): { effectiveMax: number; overriddenBy: string | null } {
  const selectedCounts: Record<OptionId, number> = {};
  for (const selections of Object.values(config)) {
    if (!selections) continue;
    for (const [optId, qty] of Object.entries(selections)) {
      if (qty > 0) selectedCounts[optId] = (selectedCounts[optId] ?? 0) + qty;
    }
  }

  let effectiveMax = group.max;
  let overriddenBy: string | null = null;
  for (const rule of rules) {
    if (rule.type !== 'overrideLimit' || rule.targetGroupId !== group.id) continue;
    if ((selectedCounts[rule.triggerOptionId] ?? 0) <= 0) continue;
    if (overriddenBy === null || rule.newMax < effectiveMax) {
      effectiveMax = rule.newMax;
      overriddenBy = rule.triggerOptionId;
    }
  }

  return { effectiveMax, overriddenBy };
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
  editingItemId,
  expiredWhileEditing,
  onChangeOptionQty,
  onChangeQuantity,
  onResetBuilder,
}: BuilderPanelProps) {
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const totalSelectedUnits = menu.groups.reduce(
    (sum, g) => sum + getGroupTotal(config[g.id]),
    0,
  );

  return (
    <section aria-label="Menu Configurator" className="space-y-4">
      {/* Top Builder Header Card */}
      <div className="overflow-hidden rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3] shadow-xs">
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-[#14452f] via-[#d49b27] to-[#14452f]"
        />
        <div className="flex flex-wrap items-start justify-between gap-4 p-5">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-[#171a16]">
                {menu.productName}
              </h1>
              <span className="rounded-full border border-[#e8cf8a] bg-[#fbf4e4] px-2.5 py-0.5 text-xs font-semibold text-[#7a5d1c]">
                {totalSelectedUnits} selected
              </span>
              {editingItemId && !expiredWhileEditing && (
                <span className="rounded-full bg-[#e6f0eb] px-2.5 py-0.5 text-xs font-semibold text-[#14452f]">
                  Editing Reservation
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#6b6e66]">
              Base plate {formatPoishaAsBdt(menu.basePricePoisha)} BDT · Build your custom plate
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6b6e66]">
                QTY
              </span>
              <div
                role="group"
                aria-label="Plate quantity"
                className="flex items-center rounded-xl border border-[#e5e0d4] bg-[#f1ede3] p-0.5"
              >
                {[1, 2, 3].map((q) => (
                  <button
                    key={q}
                    type="button"
                    aria-label={`Set item quantity ${q}`}
                    aria-pressed={quantity === q}
                    onClick={() => onChangeQuantity(q)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      quantity === q
                        ? 'bg-[#14452f] text-white shadow-xs'
                        : 'text-[#6b6e66] hover:text-[#171a16]'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              aria-label="Clear selections"
              onClick={onResetBuilder}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e5e0d4] bg-white px-3 py-1.5 text-xs font-medium text-[#171a16] hover:bg-[#f6f3eb]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 text-[#6b6e66]"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span>Clear</span>
            </button>
          </div>
        </div>
      </div>

      {/* Sticky Category Navigation & Progress Bar */}
      <nav
        aria-label="Menu Categories"
        className="sticky top-[62px] z-20 rounded-2xl border border-[#e5e0d4] bg-[#fbf9f3]/95 px-3.5 py-2.5 shadow-xs backdrop-blur-sm"
      >
        <div className="flex flex-wrap items-center gap-2">
          {menu.groups.map((group) => {
            const count = getGroupTotal(config[group.id]);
            const { effectiveMax } = getEffectiveMax(group, config, menu.rules);
            const isWithinBounds = count >= group.min && count <= effectiveMax;
            const isComplete = isWithinBounds && (count > 0 || group.min > 0);
            const isIncomplete = count < group.min || count > effectiveMax;

            return (
              <button
                key={`pill-${group.id}`}
                type="button"
                aria-controls={`group-${group.id}`}
                onClick={() => {
                  document
                    .getElementById(`group-${group.id}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition hover:brightness-95 ${
                  isComplete
                    ? 'border-[#b2d1bf] bg-[#e6f0eb] text-[#14452f]'
                    : isIncomplete
                      ? 'border-[#ecd08b] bg-[#fbf4e4] text-[#7a5d1c]'
                      : 'border-[#e2dcd0] bg-[#f4efe4] text-[#6b6e66]'
                }`}
              >
                {isComplete && <span aria-hidden="true">✓</span>}
                <span>{group.name}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                    isComplete
                      ? 'bg-white/75 text-[#14452f]'
                      : isIncomplete
                        ? 'bg-white/75 text-[#7a5d1c]'
                        : 'text-[#6b6e66]'
                  }`}
                >
                  {group.min > 0 || count > 0 ? `${count}/${effectiveMax}` : count}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Groups & Plated Option Cards */}
      {menu.groups.map((group) => {
        const groupSelections = config[group.id] ?? {};
        const groupTotal = getGroupTotal(groupSelections);
        const { effectiveMax, overriddenBy } = getEffectiveMax(
          group,
          config,
          menu.rules,
        );

        return (
          <div
            id={`group-${group.id}`}
            key={group.id}
            data-testid={`group-${group.id}`}
            className="scroll-mt-32 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div>
                <h2 className="text-sm font-bold text-[#171a16]">{group.name}</h2>
                <p className="text-[11px] text-[#6b6e66]">
                  {group.min === effectiveMax
                    ? `Pick ${group.min}`
                    : `${group.min}–${effectiveMax}`}
                  {group.step ? `, steps of ${group.step}` : ''}
                  {group.maxDistinct ? ` · max ${group.maxDistinct} distinct` : ''}
                  {group.maxPerOption ? ` · max ${group.maxPerOption} each` : ''}
                  {overriddenBy ? ` · capped by ${overriddenBy}` : ''}
                </p>
              </div>
              <span className="rounded-full bg-[#f3ead8] px-2.5 py-0.5 text-[11px] font-semibold text-[#7a5d1c]">
                {groupTotal} / {effectiveMax}
              </span>
            </div>

            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {group.options.map((option) => {
                const qty = groupSelections[option.id] ?? 0;
                const maxAddable =
                  stockResult.maxAddablePerOption[option.id] ?? Infinity;
                const isIncrementDisabled = maxAddable === 0;
                const isSelected = qty > 0;
                const imageSrc = !brokenImages[option.id] ? option.image : undefined;

                return (
                  <div
                    key={option.id}
                    data-testid={`option-${option.id}`}
                    className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition ${
                      isSelected
                        ? 'border-[#14452f] ring-1 ring-[#14452f]/20 shadow-sm'
                        : 'border-[#e5e0d4] hover:border-[#cfc7b4]'
                    }`}
                  >
                    {/* Visual Full-Width Plated Image Banner */}
                    <div className="relative h-36 w-full overflow-hidden bg-[#efeae0]">
                      {imageSrc ? (
                        <img
                          src={imageSrc}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          onError={() =>
                            setBrokenImages((prev) => ({
                              ...prev,
                              [option.id]: true,
                            }))
                          }
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-[#efebe0] to-[#e6e0d2]">
                          <div
                            aria-hidden="true"
                            className="flex h-20 w-20 items-center justify-center rounded-full border border-[#dfd8c8] bg-white text-4xl shadow-sm"
                          >
                            🍽️
                          </div>
                        </div>
                      )}

                      <span
                        data-testid={`remaining-${option.id}`}
                        className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold shadow-xs ${
                          isIncrementDisabled
                            ? 'bg-[#b42318] text-white'
                            : Number.isFinite(maxAddable) && maxAddable <= 2
                              ? 'bg-[#8a6d2b] text-white'
                              : 'bg-[#1f241d]/85 text-white'
                        }`}
                      >
                        {Number.isFinite(maxAddable)
                          ? `Left: ${maxAddable}`
                          : 'Left: Unlimited'}
                      </span>
                    </div>

                    {/* Option Details & Stepper */}
                    <div className="flex flex-1 flex-col justify-between p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-bold text-[#171a16]">
                          {option.name}
                        </h3>
                        {option.pricePoisha === 0 ? (
                          <span className="shrink-0 rounded-full bg-[#e6f0eb] px-2 py-0.5 text-[11px] font-semibold text-[#14452f]">
                            Free
                          </span>
                        ) : (
                          <span className="shrink-0 text-xs font-medium text-[#6b6e66]">
                            +{formatPoishaAsBdt(option.pricePoisha)} BDT
                          </span>
                        )}
                      </div>

                      <div
                        role="group"
                        aria-label={`${option.name} quantity controls`}
                        className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#efeae0] bg-[#faf8f3] p-1"
                      >
                        <button
                          type="button"
                          aria-label={`Decrease ${option.name}`}
                          disabled={qty <= 0}
                          onClick={() => onChangeOptionQty(group.id, option.id, -1)}
                          className="flex h-7 w-8 items-center justify-center rounded-lg border border-[#e5e0d4] bg-white text-sm font-semibold text-[#171a16] hover:bg-[#f6f3eb] disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          -
                        </button>
                        <span
                          data-testid={`qty-${option.id}`}
                          aria-live="polite"
                          className="text-sm font-bold text-[#14452f]"
                        >
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${option.name}`}
                          disabled={isIncrementDisabled}
                          onClick={() => onChangeOptionQty(group.id, option.id, 1)}
                          className="flex h-7 w-8 items-center justify-center rounded-lg bg-[#14452f] text-sm font-semibold text-white hover:bg-[#0e3423] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
