import { useState } from 'react';
import { formatDate, formatDateTime, shortAddress } from '../lib/format.js';
import { DEMO_WALLETS } from '../lib/demoWallets.js';
import { ensureSepolia, signTypedData, signTypedDataWithDemoWallet, walletErrorMessage } from '../lib/wallet.js';
import { ProofBadge } from './Credential.jsx';
import { Chip, Stat, Table, Tabs } from './ui.jsx';

const TABS = [
  { id: 'grades', label: 'Notat' },
  { id: 'attendance', label: 'Vijueshmëria' },
];
const GRADES = [5, 6, 7, 8, 9, 10];

export default function ProfessorView({ data, me, via, act }) {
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
        {tab === 'grades' ? <Grades data={data} me={me} via={via} act={act} /> : <Attendance data={data} act={act} />}
      </div>
    </>
  );
}

function Grades({ data, me, via, act }) {
  return (
    <>
      <p className="mb-4 text-sm text-muted">
        Nota vendoset vetëm për studentët që e kanë paraqitur provimin. Çdo notë nënshkruhet me portofolin tënd (EIP-712), regjistrohet si TAR në Compellio Registry dhe hash-i i saj ankorohet në blockchain.
      </p>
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
            <GradeRow key={`${s.id}-${s.grade.value}-${s.registered}`} student={s} held={data.lectures.length} me={me} via={via} act={act} />
          ))}
        </tbody>
      </Table>
    </>
  );
}

function GradeRow({ student, held, me, via, act }) {
  const current = student.grade.value;
  const [draft, setDraft] = useState(current ?? '');
  const [saving, setSaving] = useState(false);
  const [signError, setSignError] = useState(null);
  const [reason, setReason] = useState('');
  const dirty = draft !== '' && Number(draft) !== current;
  const revising = current != null; // ndryshimi i një note ekzistuese kërkon arsye
  const reasonOk = !revising || reason.trim().length >= 5;
  const versions = (student.grade.history?.length ?? 0) + (revising ? 1 : 0);

  /** 1) serveri përgatit mesazhin EIP-712  2) profesori e nënshkruan në portofol  3) serveri verifikon dhe ankoron. */
  async function save() {
    setSaving(true);
    setSignError(null);
    const grade = Number(draft);
    try {
      const note = revising ? reason.trim() : undefined;
      const typed = await act('/sems/grade/prepare', { studentId: student.id, grade, reason: note });
      if (!typed) return;
      let signature;
      try {
        // Pas rifreskimit të faqes `via` humbet; portofoli demo njihet nga adresa.
        const demo = via !== 'metamask' ? DEMO_WALLETS.find((w) => w.address === me) : null;
        if (demo) {
          signature = await signTypedDataWithDemoWallet(demo.privateKey, typed);
        } else {
          await ensureSepolia();
          signature = await signTypedData(me, typed);
        }
      } catch (err) {
        setSignError(walletErrorMessage(err, 'nënshkrimin'));
        return;
      }
      await act('/sems/grade', { studentId: student.id, grade, reason: note, timestamp: typed.message.timestamp, signature });
    } finally {
      setSaving(false);
    }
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
            <button className="btn btn-primary btn-sm" disabled={saving || !reasonOk} onClick={save}>
              {saving ? 'Duke nënshkruar…' : revising ? 'Nënshkruaj ndryshimin' : 'Nënshkruaj & ruaj'}
            </button>
          )}
        </div>
        {dirty && revising && (
          <input
            className="select mt-2 w-full min-w-56"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Arsyeja e ndryshimit (min. 5 karaktere)"
            aria-label={`Arsyeja e ndryshimit të notës për ${student.name}`}
          />
        )}
        {signError && <p className="mt-1 text-xs text-bad">{signError}</p>}
      </td>
      <td className="text-sm text-muted">
        {student.grade.by ? (
          <>
            <span className="addr" title={student.grade.by}>
              {student.grade.by === me ? 'nga ti' : shortAddress(student.grade.by)}
            </span>{' '}
            · {formatDateTime(student.grade.at)}
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <ProofBadge grade={student.grade} />
              {versions > 1 && <Chip tone="warn">{versions - 1}× ndryshuar</Chip>}
            </span>
            {student.grade.reason && <span className="mt-0.5 block text-xs">Arsyeja: {student.grade.reason}</span>}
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

  async function lockLecture(n) {
    if (window.confirm('Pas kyçjes vijueshmëria e kësaj ore nuk mund të ndryshohet më nga askush. Vazhdo?')) {
      await act('/sems/attendance/lock', { lecture: n });
    }
  }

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
          <span className="flex items-center gap-3 text-sm text-muted sm:ml-auto">
            {present.size} nga {data.students.length} të pranishëm
            {lecture.locked ? (
              <Chip tone="ok">Kyçur · e pandryshueshme</Chip>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => lockLecture(lecture.n)}>
                Mbyll orën & kyç
              </button>
            )}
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
                      disabled={lecture.locked}
                      aria-checked={here}
                      aria-label={`${s.name} i pranishëm`}
                      onClick={() => act('/sems/attendance', { lecture: lecture.n, studentId: s.id, present: !here })}
                      className={`btn btn-sm min-w-24 disabled:opacity-70 ${here ? 'bg-ok-soft text-ok hover:bg-ok-soft/70' : 'btn-secondary text-muted'}`}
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
