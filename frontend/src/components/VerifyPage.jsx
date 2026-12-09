import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { decodeCredential } from '../lib/credential.js';
import { etherscanAddress } from '../lib/wallet.js';
import { formatDateTime, shortAddress } from '../lib/format.js';
import { Chip } from './ui.jsx';

const STATUS = {
  VERIFIED: { tone: 'ok', title: 'Nota është e verifikuar', icon: '✓', box: 'border-ok/30 bg-ok-soft text-ok' },
  SIGNED_ONLY: { tone: 'warn', title: 'Nënshkrim i vlefshëm, por jo i ankoruar', icon: '!', box: 'border-warn/30 bg-warn-soft text-warn' },
  INVALID: { tone: 'bad', title: 'Nota NUK verifikohet', icon: '✗', box: 'border-bad/30 bg-bad-soft text-bad' },
};

/** Faqe publike: verifikon një notë të nënshkruar pa u kyçur. Hapet me /?verify=<kodi>. */
export default function VerifyPage({ initial }) {
  const [input, setInput] = useState(initial ?? '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function verify(raw) {
    setResult(null);
    const credential = decodeCredential(raw);
    if (!credential) {
      setError('Kodi ose linku nuk është i vlefshëm.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setResult(await api('/verify', { method: 'POST', body: credential }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (initial) verify(initial);
    // vetëm në hapje të faqes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const s = result ? STATUS[result.status] : null;

  return (
    <main className="mx-auto max-w-xl px-6 py-14">
      <p className="font-serif text-xl text-primary">SEMS</p>
      <h1 className="mt-6 text-3xl">Verifiko një notë</h1>
      <p className="mt-2 text-muted">
        Kontrollon që nota është nënshkruar nga një profesor i autorizuar, që hash-i i saj është regjistruar në Compellio Registry (TAR) dhe/ose
        ankoruar në kontratën ChainAuth në Sepolia. Nuk nevojitet kyçje.
      </p>

      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          verify(input);
        }}
      >
        <label className="text-sm font-medium" htmlFor="code">
          Linku ose kodi i notës
        </label>
        <textarea
          id="code"
          rows={3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="select mt-1 w-full font-mono text-xs"
          placeholder="https://…/?verify=eyJzdHVkZW50Ijo…"
        />
        <button className="btn btn-primary mt-3" disabled={busy || !input.trim()}>
          {busy ? 'Duke verifikuar…' : 'Verifiko'}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-6 rounded-md border border-bad/30 bg-bad-soft px-3.5 py-2.5 text-sm text-bad">
          {error}
        </p>
      )}

      {result && s && (
        <section className="mt-8" aria-live="polite">
          <div className={`flex items-start gap-3 rounded-lg border px-4 py-3.5 ${s.box}`}>
            <span className="font-serif text-2xl leading-none" aria-hidden>
              {s.icon}
            </span>
            <div>
              <p className="font-medium">{s.title}</p>
              {result.reason && <p className="mt-0.5 text-sm">{result.reason}</p>}
            </div>
          </div>

          {result.superseded && (
            <p className="mt-3 rounded-md border border-warn/30 bg-warn-soft px-3.5 py-2.5 text-sm text-warn">
              Kujdes: ky version i notës është zëvendësuar me një ndryshim më të ri. Kërko kredencialin aktual nga studenti.
            </p>
          )}

          <dl className="card mt-4 divide-y divide-line text-sm">
            <Row label="Lënda">{result.course.name}</Row>
            <Row label="Nota">
              <span className="font-serif text-xl">{result.grade}</span>
            </Row>
            <Row label="Nënshkruar më">{formatDateTime(result.signedAt)}</Row>
            {result.revision && (
              <Row label="Ndryshim notë">
                <span>{result.revision.reason || '—'}</span>
                <span className="addr mt-0.5 block break-all">zëvendëson {result.revision.previous}</span>
              </Row>
            )}
            {result.signer && (
              <Row label="Nënshkruar nga">
                <span className="addr" title={result.signer}>
                  {shortAddress(result.signer)}
                </span>{' '}
                {result.signerIsProfessorNow ? <Chip tone="ok">profesor aktiv</Chip> : <Chip tone="warn">nuk është më profesor</Chip>}
              </Row>
            )}
            <Row label="Ankoruar on-chain">
              {result.anchor ? (
                <>
                  {formatDateTime(result.anchor.anchoredAt)}
                  {result.network.mock && <span className="ml-2"><Chip tone="info">mock</Chip></span>}
                </>
              ) : (
                <span className="text-muted">jo</span>
              )}
            </Row>
            {result.registry && result.registry.status !== 'DISABLED' && (
              <Row label="Compellio Registry">
                <RegistryStatus registry={result.registry} />
              </Row>
            )}
            <Row label="Hash (EIP-712)">
              <span className="addr break-all">{result.digest}</span>
            </Row>
            <Row label="Kontrata">
              {result.network.contractAddress && !result.network.mock ? (
                <a className="addr text-primary underline" href={etherscanAddress(result.network.contractAddress)} target="_blank" rel="noreferrer noopener">
                  {shortAddress(result.network.contractAddress)} ↗ Etherscan
                </a>
              ) : (
                <span className="text-muted">modaliteti demo (pa kontratë reale)</span>
              )}
            </Row>
          </dl>
        </section>
      )}

      <p className="mt-10 text-sm">
        <a className="text-primary underline" href="/">
          ← Kthehu te hyrja
        </a>
      </p>
    </main>
  );
}

const REGISTRY = {
  REGISTERED: { tone: 'ok', text: 'Regjistruar ✓' },
  MISMATCH: { tone: 'bad', text: 'Nuk përputhet me TAR-in' },
  NOT_FOUND: { tone: 'bad', text: 'TAR nuk u gjet' },
  NOT_REGISTERED: { tone: 'warn', text: 'Nuk është regjistruar' },
  UNAVAILABLE: { tone: 'warn', text: 'Registry nuk u arrit' },
};

/** Rezultati i kontrollit të pavarur në Compellio Registry: TAR-i, versioni dhe checksum-i. */
function RegistryStatus({ registry }) {
  const r = REGISTRY[registry.status] ?? { tone: 'warn', text: registry.status };
  return (
    <>
      <Chip tone={r.tone}>{r.text}</Chip>
      {registry.mock && <span className="ml-2"><Chip tone="info">mock</Chip></span>}
      {registry.superseded && <span className="ml-2"><Chip tone="warn">version i vjetër</Chip></span>}
      {(registry.tarId || registry.receipt) && (
        <span className="addr mt-1 block break-all">
          {registry.tarId ?? `receipt ${registry.receipt}`}
          {registry.version ? ` · v${registry.version}` : ''}
        </span>
      )}
      {registry.checksum && <span className="addr block break-all text-muted">checksum {registry.checksum}</span>}
      {registry.integrity && <Integrity integrity={registry.integrity} />}
    </>
  );
}

const ON_CHAIN = {
  MATCH: { tone: 'ok', text: 'Checksum on-chain përputhet ✓' },
  MISMATCH: { tone: 'bad', text: 'Checksum on-chain NUK përputhet' },
  NOT_FOUND: { tone: 'warn', text: 'Checksum mungon në kontratë' },
  UNAVAILABLE: { tone: 'warn', text: 'Blockchain-i nuk u arrit' },
};

/** Hapi "Verify" i Compellio: SHA-256(JCS(payload)) krahasuar me checksum-in në smart contract-in e TAR-it. */
function Integrity({ integrity }) {
  const c = ON_CHAIN[integrity.onChain];
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <Chip tone={integrity.registryMatches ? 'ok' : 'bad'}>SHA-256(JCS) {integrity.registryMatches ? '= Registry ✓' : '≠ Registry'}</Chip>
      {c && <Chip tone={c.tone}>{c.text}</Chip>}
    </span>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4">
      <dt className="w-40 shrink-0 text-xs uppercase tracking-wider text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
