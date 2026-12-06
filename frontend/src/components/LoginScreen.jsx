import { useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { DEMO_WALLETS, demoWalletsEnabled } from '../lib/demoWallets.js';
import {
  connectWallet,
  ensureSepolia,
  getEthereum,
  signMessage,
  signWithDemoWallet,
  validateSiweChallenge,
  walletErrorMessage,
} from '../lib/wallet.js';

const NOTICE_STYLE = {
  error: 'border-bad/30 bg-bad-soft text-bad',
  warning: 'border-warn/30 bg-warn-soft text-warn',
  info: 'border-ok/30 bg-ok-soft text-ok',
};

const DEMO_STYLE = {
  STUDENT: 'bg-ok-soft text-ok',
  PROFESSOR: 'bg-primary-soft text-primary',
};

export default function LoginScreen({ config, notice, onDismissNotice, onLogin }) {
  const [busy, setBusy] = useState(null); // 'metamask' | adresa e portofolit demo
  const [phase, setPhase] = useState('');
  const [error, setError] = useState(null);
  const hasMetaMask = Boolean(getEthereum());

  /** demo = një nga DEMO_WALLETS, ose null për portofolin personal (MetaMask). */
  async function login(demo) {
    setBusy(demo ? demo.address : 'metamask');
    setError(null);
    onDismissNotice();
    try {
      let address;
      if (demo) {
        address = demo.address;
      } else {
        setPhase('Duke u lidhur me portofolin…');
        address = await connectWallet();
        await ensureSepolia();
      }

      setPhase(demo ? 'Duke hyrë…' : 'Konfirmo nënshkrimin në portofol…');
      const challenge = await api(`/auth/nonce/${address}`);
      validateSiweChallenge(challenge, address, config.chainId);
      const signature = demo
        ? await signWithDemoWallet(demo.privateKey, challenge.message)
        : await signMessage(address, challenge.message);

      setPhase('Duke verifikuar…');
      const session = await api('/auth/verify', { method: 'POST', body: { message: challenge.message, signature, address } });
      onLogin({ ...session, via: demo ? 'demo' : 'metamask' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : walletErrorMessage(err, 'kërkesën'));
      setBusy(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Paneli i majtë */}
      <aside className="bg-primary px-8 py-10 text-white lg:flex lg:w-[44%] lg:flex-col lg:justify-between lg:px-14 lg:py-14">
        <p className="font-serif text-2xl">SEMS</p>
        <div className="mt-8 lg:mt-0">
          <h1 className="max-w-md text-3xl leading-tight lg:text-[2.6rem]">Portali i studentëve dhe profesorëve</h1>
          <p className="mt-4 max-w-sm text-white/75">Notat, vijueshmëria dhe paraqitja e provimeve në një vend. Hyr me portofolin tënd, pa fjalëkalim.</p>
        </div>
        <p className="mt-10 hidden text-sm text-white/50 lg:block">Viti akademik 2026/27</p>
      </aside>

      {/* Hyrja */}
      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-3xl">Hyr</h2>

          {notice && (
            <div role="alert" className={`mt-6 flex items-start justify-between gap-3 rounded-md border px-3.5 py-2.5 text-sm ${NOTICE_STYLE[notice.type] ?? NOTICE_STYLE.info}`}>
              <p>{notice.text}</p>
              <button onClick={onDismissNotice} className="opacity-60 hover:opacity-100" aria-label="Mbyll">
                ×
              </button>
            </div>
          )}

          <p className="mt-8 text-sm font-medium">Me portofolin tënd</p>
          <button className="btn btn-primary mt-2 w-full py-2.5" disabled={Boolean(busy) || !hasMetaMask} onClick={() => login(null)}>
            {busy === 'metamask' ? phase : 'Hyr me MetaMask'}
          </button>
          {!hasMetaMask && (
            <p className="mt-2 text-sm text-muted">
              MetaMask nuk u gjet në këtë shfletues.{' '}
              <a className="text-primary underline" href="https://metamask.io/download/" target="_blank" rel="noreferrer noopener">
                Instaloje
              </a>
            </p>
          )}

          {demoWalletsEnabled && (
            <>
              <div className="my-7 flex items-center gap-3 text-xs uppercase tracking-wider text-muted">
                <span className="h-px flex-1 bg-line" />
                ose provo demo
                <span className="h-px flex-1 bg-line" />
              </div>
              <div className="space-y-2.5">
                {DEMO_WALLETS.map((w) => (
                  <button
                    key={w.address}
                    disabled={Boolean(busy)}
                    onClick={() => login(w)}
                    className="card group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${DEMO_STYLE[w.role]}`}>
                      {w.label[0]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{busy === w.address ? phase : `Demo si ${w.label.toLowerCase()}`}</span>
                      <span className="block text-sm text-muted">{w.who}</span>
                    </span>
                    <span className="text-muted transition-transform group-hover:translate-x-0.5" aria-hidden>
                      →
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          <p className="mt-8 text-sm text-muted">
            Je punëdhënës ose fakultet?{' '}
            <a className="text-primary underline" href="/?verify=">
              Verifiko një notë
            </a>
          </p>

          {error && (
            <p role="alert" className="mt-6 rounded-md border border-bad/30 bg-bad-soft px-3.5 py-2.5 text-sm text-bad">
              {error}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
