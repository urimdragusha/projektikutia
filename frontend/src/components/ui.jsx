export function Stat({ label, value, hint }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 font-serif text-2xl">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <nav className="flex gap-6 border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={active === t.id}
          onClick={() => onChange(t.id)}
          className={`-mb-px border-b-2 pb-2.5 text-sm font-medium transition-colors ${
            active === t.id ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
}

const CHIP = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-primary-soft text-primary',
  muted: 'bg-bg text-muted',
};

export function Chip({ tone = 'muted', children }) {
  return <span className={`chip ${CHIP[tone]}`}>{children}</span>;
}

/** Shiriti i vijueshmërisë; nën 75% shfaqet me ngjyrë paralajmëruese. */
export function AttendanceBar({ attended, held }) {
  const pct = held ? Math.round((attended / held) * 100) : 0;
  const low = pct < 75;
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${low ? 'bg-warn' : 'bg-ok'}`} style={{ width: `${pct}%` }} />
      </div>
      <span className={`text-sm tabular-nums ${low ? 'text-warn' : ''}`}>{pct}%</span>
    </div>
  );
}

export function Table({ children }) {
  return (
    <div className="card overflow-x-auto">
      <table className="table-plain">{children}</table>
    </div>
  );
}
