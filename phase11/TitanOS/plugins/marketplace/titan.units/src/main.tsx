/**
 * Unit Converter - the marketplace conversion application package
 * (016 Phase 11 / 014 section 6: Application Plugins). A real
 * sandboxed application: length, mass and temperature conversion with
 * live unit swap, installed and loaded through the Phase 4 plugin
 * framework after the Phase 11 marketplace pipeline validates and
 * signs it.
 */
import { useMemo, useState } from 'react';
import { definePlugin } from '../../../../packages/sdk/src/plugin-authoring';

interface Unit {
  readonly id: string;
  readonly label: string;
  /** Convert one of this unit to the canonical base. */
  readonly toBase: (value: number) => number;
  /** Convert canonical base units into this unit. */
  readonly fromBase: (value: number) => number;
}

interface Category {
  readonly id: string;
  readonly label: string;
  readonly base: string;
  readonly units: readonly Unit[];
  /** Temperature needs offset conversions, handled per-pair. */
  readonly custom?: (value: number, from: string, to: string) => number;
}

const CATEGORIES: readonly Category[] = [
  {
    id: 'length',
    label: 'Length',
    base: 'm',
    units: [
      { id: 'mm', label: 'millimeters', toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
      { id: 'cm', label: 'centimeters', toBase: (v) => v / 100, fromBase: (v) => v * 100 },
      { id: 'm', label: 'meters', toBase: (v) => v, fromBase: (v) => v },
      { id: 'km', label: 'kilometers', toBase: (v) => v * 1000, fromBase: (v) => v / 1000 },
      { id: 'in', label: 'inches', toBase: (v) => v * 0.0254, fromBase: (v) => v / 0.0254 },
      { id: 'ft', label: 'feet', toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048 },
      { id: 'mi', label: 'miles', toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344 },
    ],
  },
  {
    id: 'mass',
    label: 'Mass',
    base: 'kg',
    units: [
      { id: 'mg', label: 'milligrams', toBase: (v) => v / 1_000_000, fromBase: (v) => v * 1_000_000 },
      { id: 'g', label: 'grams', toBase: (v) => v / 1000, fromBase: (v) => v * 1000 },
      { id: 'kg', label: 'kilograms', toBase: (v) => v, fromBase: (v) => v },
      { id: 't', label: 'tonnes', toBase: (v) => v * 1000, fromBase: (v) => v / 1000 },
      { id: 'lb', label: 'pounds', toBase: (v) => v * 0.45359237, fromBase: (v) => v / 0.45359237 },
      { id: 'oz', label: 'ounces', toBase: (v) => v * 0.028349523, fromBase: (v) => v / 0.028349523 },
    ],
  },
  {
    id: 'temperature',
    label: 'Temperature',
    base: 'C',
    units: [
      { id: 'C', label: 'Celsius', toBase: (v) => v, fromBase: (v) => v },
      { id: 'F', label: 'Fahrenheit', toBase: (v) => (v - 32) / 1.8, fromBase: (v) => v * 1.8 + 32 },
      { id: 'K', label: 'Kelvin', toBase: (v) => v - 273.15, fromBase: (v) => v + 273.15 },
    ],
  },
];

function format(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6;
  return Number(value.toFixed(digits)).toLocaleString('en-US', {
    maximumFractionDigits: digits,
  });
}

export default definePlugin({
  app: {
    name: 'Unit Converter',
    description:
      'Marketplace application: live length, mass and temperature conversion with instant unit swap.',
    icon: 'ruler',
  },
  component: ConverterView,
});

function ConverterView() {
  const [categoryId, setCategoryId] = useState<string>(CATEGORIES[0]!.id);
  const category = useMemo(
    () => CATEGORIES.find((entry) => entry.id === categoryId) ?? CATEGORIES[0]!,
    [categoryId],
  );
  const [fromId, setFromId] = useState<string>(category.units[2]!.id);
  const [toId, setToId] = useState<string>(category.units[3]!.id);
  const [amount, setAmount] = useState<string>('1');

  const parsed = Number.parseFloat(amount);
  const from = category.units.find((unit) => unit.id === fromId) ?? category.units[0]!;
  const to = category.units.find((unit) => unit.id === toId) ?? category.units[1]!;
  const result = Number.isFinite(parsed) ? to.fromBase(from.toBase(parsed)) : Number.NaN;

  function switchCategory(nextId: string): void {
    const next = CATEGORIES.find((entry) => entry.id === nextId) ?? CATEGORIES[0]!;
    setCategoryId(next.id);
    setFromId(next.units[2]!.id);
    setToId(next.units[3]!.id);
  }

  function swap(): void {
    setFromId(to.id);
    setToId(from.id);
  }

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5" data-testid="units-view">
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight" data-testid="units-title">
            Unit Converter
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Installed from the marketplace: exact decimal factors, no rounding shortcuts.
          </p>
        </header>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => switchCategory(entry.id)}
              data-testid={`units-category-${entry.id}`}
              className={`h-8 rounded-md border px-3 text-xs font-medium ${
                entry.id === category.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-foreground hover:bg-accent'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="units-from">
              From
            </label>
            <input
              id="units-from"
              type="number"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
              data-testid="units-amount"
            />
            <select
              value={fromId}
              onChange={(event) => setFromId(event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              data-testid="units-from-unit"
            >
              {category.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.label} ({unit.id})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={swap}
            className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-3 text-sm hover:bg-accent"
            data-testid="units-swap"
            aria-label="Swap units"
          >
            ⇄
          </button>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="units-to">
              To
            </label>
            <output
              className="flex h-9 items-center rounded-md border border-border bg-muted px-3 font-mono text-sm tabular-nums"
              data-testid="units-result"
            >
              {Number.isFinite(result) ? format(result) : '—'}
            </output>
            <select
              id="units-to"
              value={toId}
              onChange={(event) => setToId(event.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              data-testid="units-to-unit"
            >
              {category.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.label} ({unit.id})
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-xs text-muted-foreground" data-testid="units-formula">
          1 {from.id} = {format(to.fromBase(from.toBase(1)))} {to.id}
        </p>
      </div>
    </div>
  );
}
