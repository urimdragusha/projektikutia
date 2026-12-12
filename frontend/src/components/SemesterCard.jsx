import { useState } from 'react';

// Karta "Semestri": semestri aktual dhe historiku i regjistrimeve. Mund të fshihet (zgjedhja ruhet në shfletues).
const KEY = 'sems.semester.hidden';

function readHidden() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function formatDay(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function EyeIcon({ off }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M3 3l18 18" />}
    </svg>
  );
}

function NotebookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6 text-muted" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="5" y="4" width="13" height="16" rx="1.5" />
      <path d="M8 2.5v3M11.5 2.5v3M15 2.5v3M8.5 10h6M8.5 13h6M8.5 16h4" />
    </svg>
  );
}

/** Lëndët e një semestri: profesori dhe nota (semestrat e kaluar) ose statusi (semestri aktual). */
function CourseList({ courses }) {
  return (
    <ul className="mt-3 divide-y divide-line rounded-md border border-line bg-card text-sm">
      {courses.map((c) => (
        <li key={c.code} className="flex items-center justify-between gap-4 px-3 py-2">
          <div>
            <p>{c.name}</p>
            <p className="text-xs text-muted">{c.professor}</p>
          </div>
          <span className={`whitespace-nowrap ${c.grade != null ? 'font-serif text-lg' : 'text-muted'}`}>{c.grade ?? 'pa notë'}</span>
        </li>
      ))}
    </ul>
  );
}

export default function SemesterCard({ semesters }) {
  const [hidden, setHidden] = useState(readHidden);
  const [open, setOpen] = useState(null); // numri i semestrit me lëndët e hapura
  if (!semesters?.current) return null;
  const { current, history } = semesters;

  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    try {
      localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      /* ruajtja në shfletues nuk është e disponueshme */
    }
  };

  return (
    <section className="card mt-8 overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="flex items-center gap-3 font-sans text-lg font-semibold text-muted">
          <NotebookIcon />
          Semestri
        </h2>
        <button className="btn btn-secondary btn-sm flex items-center gap-1.5" onClick={toggle} aria-expanded={!hidden}>
          <EyeIcon off={!hidden} />
          {hidden ? 'Shfaqe' : 'Fshehe'}
        </button>
      </div>

      {!hidden && (
        <div className="px-5 py-5">
          <div className="rounded-lg border border-bad/25 border-l-4 border-l-bad bg-bad-soft px-5 py-4">
            <p className="text-xs font-bold tracking-wider text-bad uppercase">Semestri aktual</p>
            <p className="mt-2 text-lg font-semibold">{current.label}</p>
            <p className="mt-0.5 text-muted">
              {current.year} · regjistruar më {formatDay(current.registeredAt)}
            </p>
            {current.courses?.length > 0 && (
              <button className="mt-2 text-sm font-medium text-primary hover:underline" onClick={() => setOpen(open === current.number ? null : current.number)}>
                {open === current.number ? 'Fshih lëndët' : `Lëndët (${current.courses.length})`}
              </button>
            )}
            {open === current.number && <CourseList courses={current.courses} />}
          </div>

          {history.length > 0 && (
            <>
              <p className="mt-6 text-xs font-bold tracking-wider text-muted uppercase">Historiku i regjistrimeve</p>
              <ul className="mt-2 max-h-[32rem] space-y-2 overflow-y-auto pr-1">
                {history.map((s) => (
                  <li key={s.number} className="rounded-lg border border-line px-4 py-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p>{s.label}</p>
                        <p className="text-sm text-muted">
                          {s.year}
                          {s.average != null && ` · mesatarja ${s.average}`}
                        </p>
                        {s.courses?.length > 0 && (
                          <button className="mt-1 text-sm font-medium text-primary hover:underline" onClick={() => setOpen(open === s.number ? null : s.number)}>
                            {open === s.number ? 'Fshih lëndët' : `Lëndët dhe notat (${s.courses.length})`}
                          </button>
                        )}
                      </div>
                      <p className="text-sm whitespace-nowrap text-muted tabular-nums">{formatDay(s.registeredAt)}</p>
                    </div>
                    {open === s.number && <CourseList courses={s.courses} />}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
