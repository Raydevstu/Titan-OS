/**
 * Titan Clock - the marketplace Clock application package
 * (016 Phase 11 / 014 section 6: Application Plugins).
 *
 * A real sandboxed application installed through the marketplace
 * pipeline: the manifest is validated, the signature verified, the
 * package installed through the Phase 4 plugin loader and the app
 * registered in the App Catalog - the same registry every system app
 * uses (003 section 34).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { definePlugin } from '../../../../packages/sdk/src/plugin-authoring';

interface ZoneOption {
  readonly id: string;
  readonly label: string;
  readonly offsetMinutes: number;
}

const ZONES: readonly ZoneOption[] = [
  { id: 'utc', label: 'UTC', offsetMinutes: 0 },
  { id: 'pst', label: 'Los Angeles (UTC-8)', offsetMinutes: -480 },
  { id: 'nyc', label: 'New York (UTC-5)', offsetMinutes: -300 },
  { id: 'lon', label: 'London (UTC+0)', offsetMinutes: 0 },
  { id: 'ber', label: 'Berlin (UTC+1)', offsetMinutes: 60 },
  { id: 'bom', label: 'Mumbai (UTC+5:30)', offsetMinutes: 330 },
  { id: 'tok', label: 'Tokyo (UTC+9)', offsetMinutes: 540 },
];

/** Format an offset in minutes as a UTC±HH:MM label. */
function offsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absolute = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const minutes = String(absolute % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${minutes}`;
}

function zoneNow(offsetMinutes: number, now: Date): Date {
  return new Date(now.getTime() + (offsetMinutes + now.getTimezoneOffset()) * 60_000);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export default definePlugin({
  app: {
    name: 'Titan Clock',
    description:
      'Marketplace application: live analog clock with digital readout, world zones and an elapsed-session counter (v1.1.0).',
    icon: 'clock',
  },
  component: ClockView,
  onLoad(context) {
    context.logger.info('Titan Clock installed through the marketplace', {
      pluginId: context.pluginId,
    });
  },
});

function ClockView() {
  const [now, setNow] = useState<Date>(() => new Date());
  const [zoneId, setZoneId] = useState<string>('utc');
  const [paused, setPaused] = useState<boolean>(false);
  const [activatedAt] = useState<number>(() => Date.now());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (paused) return;
    timer.current = setInterval(() => setNow(new Date()), 1000);
    return () => {
      if (timer.current !== null) clearInterval(timer.current);
    };
  }, [paused]);

  const zone = useMemo(
    () => ZONES.find((option) => option.id === zoneId) ?? ZONES[0]!,
    [zoneId],
  );
  const zoned = zoneNow(zone.offsetMinutes, now);
  const elapsedMs = Date.now() - activatedAt;
  const elapsedLabel = `${Math.floor(elapsedMs / 60_000)}m ${Math.floor((elapsedMs % 60_000) / 1000)}s`;

  const seconds = zoned.getSeconds();
  const minutes = zoned.getMinutes();
  const hours = zoned.getHours() % 12;
  const secondAngle = seconds * 6;
  const minuteAngle = minutes * 6 + seconds * 0.1;
  const hourAngle = hours * 30 + minutes * 0.5;

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5" data-testid="clock-view">
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight" data-testid="clock-title">
            Titan Clock
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            A marketplace application package: validated, signed and installed through the
            Phase 11 pipeline, then loaded by the Phase 4 plugin sandbox.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-border bg-card p-4">
            <svg
              viewBox="0 0 200 200"
              className="mx-auto h-48 w-48"
              role="img"
              aria-label={`Analog clock showing ${pad(zoned.getHours())}:${pad(minutes)}`}
              data-testid="clock-dial"
            >
              <circle cx="100" cy="100" r="94" className="fill-muted stroke-border" strokeWidth="4" />
              {Array.from({ length: 12 }, (_, index) => {
                const angle = (index * 30 * Math.PI) / 180;
                const x1 = 100 + Math.sin(angle) * 80;
                const y1 = 100 - Math.cos(angle) * 80;
                const x2 = 100 + Math.sin(angle) * 86;
                const y2 = 100 - Math.cos(angle) * 86;
                return (
                  <line
                    key={index}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    className="stroke-foreground/60"
                    strokeWidth="2"
                  />
                );
              })}
              <line
                x1="100"
                y1="100"
                x2={100 + Math.sin((hourAngle * Math.PI) / 180) * 46}
                y2={100 - Math.cos((hourAngle * Math.PI) / 180) * 46}
                className="stroke-foreground"
                strokeWidth="6"
                strokeLinecap="round"
                data-testid="clock-hour-hand"
              />
              <line
                x1="100"
                y1="100"
                x2={100 + Math.sin((minuteAngle * Math.PI) / 180) * 66}
                y2={100 - Math.cos((minuteAngle * Math.PI) / 180) * 66}
                className="stroke-foreground"
                strokeWidth="4"
                strokeLinecap="round"
                data-testid="clock-minute-hand"
              />
              <line
                x1="100"
                y1="100"
                x2={100 + Math.sin((secondAngle * Math.PI) / 180) * 74}
                y2={100 - Math.cos((secondAngle * Math.PI) / 180) * 74}
                className="stroke-primary"
                strokeWidth="2"
                strokeLinecap="round"
                data-testid="clock-second-hand"
              />
              <circle cx="100" cy="100" r="4" className="fill-primary" />
            </svg>
          </div>

          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">
                {zone.label} · {offsetLabel(zone.offsetMinutes)}
              </p>
              <p
                className="mt-1 font-mono text-4xl font-semibold tabular-nums"
                data-testid="clock-digital"
              >
                {paused ? '--:--:--' : `${pad(zoned.getHours())}:${pad(minutes)}:${pad(seconds)}`}
              </p>
              <p className="mt-1 text-xs text-muted-foreground" data-testid="clock-elapsed">
                Session elapsed: {elapsedLabel}
              </p>
            </div>

            <label className="text-xs font-medium" htmlFor="clock-zone">
              Zone
            </label>
            <select
              id="clock-zone"
              value={zoneId}
              onChange={(event) => setZoneId(event.target.value)}
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
              data-testid="clock-zone-select"
            >
              {ZONES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setPaused((value) => !value)}
              className="inline-flex h-9 items-center justify-center rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-accent"
              data-testid="clock-pause"
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
