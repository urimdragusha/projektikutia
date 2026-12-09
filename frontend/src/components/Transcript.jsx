import { useState } from 'react';
import { formatDateTime, shortAddress } from '../lib/format.js';
import { ProofBadge, ShareDialog } from './Credential.jsx';
import GradeChart from './GradeChart.jsx';
import { Table } from './ui.jsx';

/** Transkripta e notave: tabela me nënshkruesin e çdo note, grafiku dhe historia e ndryshimeve me arsye. */
export default function Transcript({ student, summary, courses }) {
  const [sharing, setSharing] = useState(null);
  const current = courses.find((c) => c.code === sharing);
  const graded = courses.filter((c) => c.grade.value != null);
  const revised = courses.filter((c) => (c.grade.history ?? []).length > 0);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-muted">
          {student.name} · indeksi {student.index} · çdo notë është e nënshkruar nga profesori i lëndës (EIP-712).
        </p>
        <button className="btn btn-secondary btn-sm print:hidden" onClick={() => window.print()}>
          Printo / ruaj si PDF
        </button>
      </div>

      <Table>
        <thead>
          <tr>
            <th>Lënda</th>
            <th>Nota</th>
            <th>Nënshkruar nga</th>
            <th>Data</th>
            <th>Vërtetimi</th>
          </tr>
        </thead>
        <tbody>
          {courses.map((c) => (
            <tr key={c.code}>
              <td>
                <p>{c.name}</p>
                <p className="addr">{c.code}</p>
              </td>
              <td>{c.grade.value != null ? <span className="font-serif text-xl">{c.grade.value}</span> : <span className="text-muted">pa notë</span>}</td>
              <td className="text-sm">
                {c.grade.by ? (
                  <>
                    <p>{c.grade.byName}</p>
                    <p className="addr" title={c.grade.by}>
                      {shortAddress(c.grade.by)}
                    </p>
                  </>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </td>
              <td className="whitespace-nowrap text-sm text-muted">{c.grade.at ? formatDateTime(c.grade.at) : '—'}</td>
              <td>
                <div className="flex flex-wrap items-center gap-2">
                  <ProofBadge grade={c.grade} />
                  {c.credential && (
                    <button className="btn btn-secondary btn-sm print:hidden" onClick={() => setSharing(c.code)}>
                      Ndaj / QR
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>

      <section className="card mt-8 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl">Grafiku i notave</h2>
          <p className="text-sm text-muted">
            {graded.length} nga {courses.length} lëndë të notuara · mesatarja {summary.average ?? '—'}
          </p>
        </div>
        <div className="mt-3">
          <GradeChart courses={courses} average={summary.average} />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-xl">Historia e ndryshimeve</h2>
        {revised.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Asnjë notë nuk është ndryshuar. Çdo ndryshim i ardhshëm regjistrohet këtu me arsyen, si version i ri në Compellio Registry, dhe ankorohet në blockchain.</p>
        ) : (
          <div className="mt-3 space-y-4">
            {revised.map((c) => (
              <History key={c.code} course={c} />
            ))}
          </div>
        )}
      </section>

      {current?.credential && <ShareDialog course={current} onClose={() => setSharing(null)} />}
    </>
  );
}

function History({ course }) {
  const versions = [...(course.grade.history ?? []), { ...course.grade, current: true }];
  return (
    <div className="card p-4">
      <p className="font-medium">{course.name}</p>
      <ol className="mt-3 space-y-3 border-l border-line pl-4">
        {versions.map((v, i) => (
          <li key={v.proof?.digest ?? i} className="relative">
            <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${v.current ? 'bg-primary' : 'bg-line'}`} aria-hidden />
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif text-lg">{v.value}</span>
              <span className="text-sm text-muted">
                {v.at ? formatDateTime(v.at) : ''} · {v.by ? shortAddress(v.by) : '—'}
              </span>
              {v.current && <span className="chip bg-primary-soft text-primary">aktuale</span>}
              <ProofBadge grade={v} />
            </div>
            {v.reason && <p className="mt-0.5 text-sm">Arsyeja: {v.reason}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
