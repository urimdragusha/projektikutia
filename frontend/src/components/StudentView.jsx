import { useState } from 'react';
import { formatDateTime, shortAddress } from '../lib/format.js';
import { ProofBadge, ShareDialog } from './Credential.jsx';
import SemesterCard from './SemesterCard.jsx';
import Transcript from './Transcript.jsx';
import { AttendanceBar, Chip, Stat, Table, Tabs } from './ui.jsx';

const TABS = [
  { id: 'grades', label: 'Notat' },
  { id: 'transcript', label: 'Transkripta' },
  { id: 'attendance', label: 'Vijueshmëria' },
  { id: 'exams', label: 'Provimet' },
];

export default function StudentView({ data, act }) {
  const [tab, setTab] = useState('grades');
  const { student, summary, courses } = data;

  return (
    <>
      <h1 className="text-3xl">{student.name}</h1>
      <p className="mt-1 text-muted">
        Indeksi {student.index} · Viti akademik 2026/27
      </p>

      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        <Stat label="Mesatarja" value={summary.average ?? '—'} />
        <Stat label="Provime të kaluara" value={`${summary.passed} / ${summary.total}`} />
        <Stat label="Vijueshmëria" value={summary.attendancePct != null ? `${summary.attendancePct}%` : '—'} hint="minimumi 75%" />
      </div>

      <SemesterCard semesters={data.semesters} />

      <div className="mt-10">
        <Tabs tabs={TABS} active={tab} onChange={setTab} />
      </div>
      <div className="mt-6">
        {tab === 'grades' && <Grades courses={courses} />}
        {tab === 'transcript' && <Transcript student={student} summary={summary} courses={courses} />}
        {tab === 'attendance' && <Attendance courses={courses} />}
        {tab === 'exams' && <Exams courses={courses} period={data.examPeriod} act={act} />}
      </div>
    </>
  );
}

function CourseCell({ c }) {
  return (
    <td>
      <p>{c.name}</p>
      <p className="text-sm text-muted">{c.professor}</p>
    </td>
  );
}

function Grades({ courses }) {
  const [sharing, setSharing] = useState(null);
  const current = courses.find((c) => c.code === sharing);
  return (
    <>
    <Table>
      <thead>
        <tr>
          <th>Lënda</th>
          <th>Nota</th>
          <th>Vendosur nga</th>
          <th>Vërtetimi</th>
        </tr>
      </thead>
      <tbody>
        {courses.map((c) => (
          <tr key={c.code}>
            <CourseCell c={c} />
            <td>{c.grade.value != null ? <span className="font-serif text-xl">{c.grade.value}</span> : <span className="text-muted">pa notë</span>}</td>
            <td className="text-sm text-muted">
              {c.grade.by ? (
                <>
                  <span className="addr" title={c.grade.by}>
                    {shortAddress(c.grade.by)}
                  </span>{' '}
                  · {formatDateTime(c.grade.at)}
                </>
              ) : (
                '—'
              )}
            </td>
            <td>
              <div className="flex flex-wrap items-center gap-2">
                <ProofBadge grade={c.grade} />
                {c.credential && (
                  <button className="btn btn-secondary btn-sm" onClick={() => setSharing(c.code)}>
                    Ndaj / QR
                  </button>
                )}
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
    {current?.credential && <ShareDialog course={current} onClose={() => setSharing(null)} />}
    </>
  );
}

function Attendance({ courses }) {
  return (
    <Table>
      <thead>
        <tr>
          <th>Lënda</th>
          <th>Orë të ndjekura</th>
          <th>Përqindja</th>
        </tr>
      </thead>
      <tbody>
        {courses.map((c) => (
          <tr key={c.code}>
            <CourseCell c={c} />
            <td className="tabular-nums">
              {c.attendance.attended} / {c.attendance.held}
            </td>
            <td>
              <AttendanceBar {...c.attendance} />
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function Exams({ courses, period, act }) {
  const [busy, setBusy] = useState(null);

  async function toggle(c) {
    setBusy(c.code);
    await act('/sems/exam-registration', { course: c.code, register: !c.registered });
    setBusy(null);
  }

  return (
    <>
      <p className="mb-4 text-sm text-muted">{period} · paraqitja është e hapur</p>
      <Table>
        <thead>
          <tr>
            <th>Lënda</th>
            <th>Data</th>
            <th>Salla</th>
            <th>Statusi</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {courses.map((c) => {
            const graded = c.grade.value != null;
            return (
              <tr key={c.code}>
                <CourseCell c={c} />
                <td className="whitespace-nowrap tabular-nums">{formatDateTime(c.exam.date)}</td>
                <td className="whitespace-nowrap">{c.exam.room}</td>
                <td>
                  {graded ? <Chip tone="ok">Notuar · {c.grade.value}</Chip> : c.registered ? <Chip tone="info">Paraqitur</Chip> : <Chip>Pa paraqitur</Chip>}
                </td>
                <td className="text-right">
                  {!graded && (
                    <button
                      className={`btn btn-sm ${c.registered ? 'btn-secondary' : 'btn-primary'}`}
                      disabled={busy === c.code}
                      onClick={() => toggle(c)}
                    >
                      {c.registered ? 'Anulo' : 'Paraqit'}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </>
  );
}
