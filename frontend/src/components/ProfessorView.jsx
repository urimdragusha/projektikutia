import { useState } from 'react';
import { formatDate, formatDateTime, shortAddress } from '../lib/format.js';
import { Chip, Stat, Table, Tabs } from './ui.jsx';

const TABS = [
  { id: 'grades', label: 'Notat' },
  { id: 'attendance', label: 'Vijueshmëria' },
];
const GRADES = [5, 6, 7, 8, 9, 10];

export default function ProfessorView({ data, me, act }) {
  const [tab, setTab] = useState('grades');
  const registered = data.students.filter((s) => s.registered).length;
  const held = data.lectures.length;
  const avgAttendance = held
    ? Math.round((data.students.reduce((a, s) => a + s.attended, 0) / (data.students.length * held)) * 100)
    : 0;

  return (
    <>
      <h1 className="text-3xl">{data.course.name}</h1>
      <p className="mt-1 text-muted">
        {data.examPeriod} · provimi më {formatDateTime(data.exam.date)}, {data.exam.room}
      </p>

      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        <Stat label="Studentë" value={data.students.length} />
        <Stat label="Paraqitur provimin" value={`${registered} / ${data.students.length}`} />
        <Stat label="Vijueshmëria mesatare" value={`${avgAttendance}%`} hint={`${held} orë të mbajtura`} />
      </div>

      <div className="mt-10">
        <Tabs tabs={TABS} active={tab} onChange={setTab} />
      </div>
      <div className="mt-6">
        {tab === 'grades' ? <Grades data={data} me={me} act={act} /> : <Attendance data={data} act={act} />}
      </div>
    </>
  );
}

function Grades({ data, me, act }) {
  return (
    <>
      <p className="mb-4 text-sm text-muted">Nota vendoset vetëm për studentët që e kanë paraqitur provimin.</p>
      <Table>
        <thead>
          <tr>
            <th>Studenti</th>
            <th>Provimi</th>
            <th>Vijueshmëria</th>
            <th>Nota</th>
            <th>Ndryshuar</th>
          </tr>
        </thead>
        <tbody>
          {data.students.map((s) => (
            <GradeRow key={`${s.id}-${s.grade.value}-${s.registered}`} student={s} held={data.lectures.length} me={me} act={act} />
          ))}
        </tbody>
      </Table>
    </>
  );
}

function GradeRow({ student, held, me, act }) {
  const current = student.grade.value;
  const [draft, setDraft] = useState(current ?? '');
  const [saving, setSaving] = useState(false);
  const dirty = draft !== '' && Number(draft) !== current;

  async function save() {
    setSaving(true);
    await act('/sems/grade', { studentId: student.id, grade: Number(draft) });
    setSaving(false);
  }

  return (
    <tr>
      <td>
        <p>{student.name}</p>
        <p className="addr">{student.index}</p>
      </td>
      <td>{student.registered ? <Chip tone="info">Paraqitur</Chip> : <Chip>Jo</Chip>}</td>
      <td className="tabular-nums">
        {student.attended} / {held}
      </td>
      <td>
        <div className="flex items-center gap-2">
          <select
            className="select"
            value={draft}
            disabled={!student.registered}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={`Nota për ${student.name}`}
          >
            <option value="" disabled>
              —
            </option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          {dirty && (
            <button className="btn btn-primary btn-sm" disabled={saving} onClick={save}>
              {saving ? 'Duke ruajtur…' : 'Ruaj'}
            </button>
          )}
        </div>
      </td>
      <td className="text-sm text-muted">
        {student.grade.by ? (
          <>
            <span className="addr" title={student.grade.by}>
              {student.grade.by === me ? 'nga ti' : shortAddress(student.grade.by)}
            </span>{' '}
            · {formatDateTime(student.grade.at)}
          </>
        ) : (
          '—'
        )}
      </td>
    </tr>
  );
}

function Attendance({ data, act }) {
  const last = data.lectures[data.lectures.length - 1]?.n ?? null;
  const [selected, setSelected] = useState(last);
  const lecture = data.lectures.find((l) => l.n === selected) ?? data.lectures[data.lectures.length - 1];
  const present = new Set(lecture?.present ?? []);

  async function addLecture() {
    const res = await act('/sems/lecture');
    if (res) setSelected(res.lecture);
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="select py-1.5" value={lecture?.n ?? ''} onChange={(e) => setSelected(Number(e.target.value))} aria-label="Zgjidh orën">
          {data.lectures.map((l) => (
            <option key={l.n} value={l.n}>
              Ora {l.n} · {formatDate(l.date)}
            </option>
          ))}
        </select>
        <button className="btn btn-secondary" onClick={addLecture}>
          + Orë e re
        </button>
        {lecture && (
          <span className="text-sm text-muted sm:ml-auto">
            {present.size} nga {data.students.length} të pranishëm
          </span>
        )}
      </div>

      {lecture && (
        <Table>
          <thead>
            <tr>
              <th>Studenti</th>
              <th className="text-right">I pranishëm</th>
            </tr>
          </thead>
          <tbody>
            {data.students.map((s) => {
              const here = present.has(s.id);
              return (
                <tr key={s.id}>
                  <td>
                    <p>{s.name}</p>
                    <p className="addr">{s.index}</p>
                  </td>
                  <td className="text-right">
                    <button
                      role="switch"
                      aria-checked={here}
                      aria-label={`${s.name} i pranishëm`}
                      onClick={() => act('/sems/attendance', { lecture: lecture.n, studentId: s.id, present: !here })}
                      className={`btn btn-sm min-w-24 ${here ? 'bg-ok-soft text-ok hover:bg-ok-soft/70' : 'btn-secondary text-muted'}`}
                    >
                      {here ? 'Prezent' : 'Mungon'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}
