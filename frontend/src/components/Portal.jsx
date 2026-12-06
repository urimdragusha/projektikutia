import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, isSessionEnd, sessionEndMessage } from '../lib/api.js';
import { ROLE_LABEL, shortAddress } from '../lib/format.js';
import ProfessorView from './ProfessorView.jsx';
import StudentView from './StudentView.jsx';

const POLL_MS = 5000;

export default function Portal({ session, onEndSession }) {
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState(null);
  const ended = useRef(false);

  /** 401/403 nga serveri => sesioni mbaron menjëherë (p.sh. roli u hoq në blockchain). */
  const handleError = useCallback(
    (err) => {
      if (isSessionEnd(err)) {
        if (!ended.current) {
          ended.current = true;
          onEndSession({ type: 'error', text: sessionEndMessage(err) }, { callServer: false });
        }
        return;
      }
      setProblem(err instanceof ApiError ? err.message : String(err));
    },
    [onEndSession],
  );

  const refresh = useCallback(async () => {
    try {
      setData(await api('/sems/me'));
    } catch (err) {
      handleError(err);
    }
  }, [handleError]);

  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, POLL_MS);
    // Sesioni (JWT) zgjat 15 minuta.
    const expiry = setTimeout(() => {
      if (!ended.current) {
        ended.current = true;
        onEndSession({ type: 'warning', text: 'Sesioni skadoi. Hyr përsëri.' });
      }
    }, Math.max(0, new Date(session.expiresAt).getTime() - Date.now()));
    return () => {
      clearInterval(poll);
      clearTimeout(expiry);
    };
  }, [refresh, session.expiresAt, onEndSession]);

  useEffect(() => {
    if (!problem) return;
    const t = setTimeout(() => setProblem(null), 5000);
    return () => clearTimeout(t);
  }, [problem]);

  /** Veprim POST; kthen të dhënat ose null nëse dështoi. */
  const act = useCallback(
    async (path, body = {}) => {
      try {
        const res = await api(path, { method: 'POST', body });
        await refresh();
        return res;
      } catch (err) {
        handleError(err);
        return null;
      }
    },
    [handleError, refresh],
  );

  const role = data?.role ?? session.role;
  const name = role === 'STUDENT' ? data?.student?.name : data?.course?.professor;

  return (
    <div className="min-h-screen">
      <header className="bg-primary text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-3">
          <span className="font-serif text-xl">SEMS</span>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-right leading-tight sm:block">
              <span className="block">{name ?? ROLE_LABEL[role]}</span>
              <span className="block font-mono text-[11.5px] text-white/60" title={session.address}>
                {ROLE_LABEL[role]} · {shortAddress(session.address)}
              </span>
            </span>
            <button
              className="rounded-md border border-white/25 px-3 py-1.5 hover:bg-white/10"
              onClick={() => onEndSession({ type: 'info', text: 'Dolët nga SEMS.' })}
            >
              Dil
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        {problem && <p className="mb-6 rounded-md border border-bad/30 bg-bad-soft px-4 py-2.5 text-sm text-bad">{problem}</p>}

        {!data ? (
          <p className="text-muted">Duke u ngarkuar…</p>
        ) : role === 'PROFESSOR' ? (
          <ProfessorView data={data} me={session.address} via={session.via} act={act} />
        ) : (
          <StudentView data={data} act={act} />
        )}
      </main>
    </div>
  );
}
