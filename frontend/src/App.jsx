import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { getEthereum } from './lib/wallet.js';
import LoginScreen from './components/LoginScreen.jsx';
import Portal from './components/Portal.jsx';
import VerifyPage from './components/VerifyPage.jsx';

export default function App() {
  const [config, setConfig] = useState(null);
  const [bootError, setBootError] = useState(null);
  const [session, setSession] = useState(null);
  const [notice, setNotice] = useState(null);

  const boot = useCallback(async () => {
    setBootError(null);
    try {
      setConfig(await api('/config'));
      // Rikthe sesionin ekzistues (cookie HttpOnly) — serveri e rikontrollon on-chain.
      setSession(await api('/auth/me').catch(() => null));
    } catch (err) {
      setBootError(err.message);
    }
  }, []);

  useEffect(() => {
    boot();
  }, [boot]);

  const endSession = useCallback(async (message, { callServer = true } = {}) => {
    if (callServer) await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    setSession(null);
    setNotice(message ?? null);
  }, []);

  // Nëse llogaria në MetaMask ndryshon gjatë një sesioni MetaMask, sesioni mbyllet.
  useEffect(() => {
    const eth = getEthereum();
    if (!eth?.on || session?.via !== 'metamask') return;
    const onAccounts = (accounts) => {
      if (accounts?.[0]?.toLowerCase() !== session.address.toLowerCase()) {
        endSession({ type: 'warning', text: 'Llogaria në MetaMask u ndryshua, prandaj sesioni u mbyll.' });
      }
    };
    eth.on('accountsChanged', onAccounts);
    return () => eth.removeListener?.('accountsChanged', onAccounts);
  }, [session, endSession]);

  // Faqe publike e verifikimit (/?verify=...): nuk kërkon kyçje.
  const params = new URLSearchParams(window.location.search);
  if (params.has('verify')) return <VerifyPage initial={params.get('verify')} />;

  if (bootError) {
    return (
      <main className="mx-auto max-w-md px-6 py-24">
        <h1 className="text-2xl">Serveri nuk përgjigjet</h1>
        <p className="mt-2 text-muted">{bootError}</p>
        <button className="btn btn-secondary mt-6" onClick={boot}>
          Provo përsëri
        </button>
      </main>
    );
  }
  if (!config) return <p className="px-6 py-24 text-center text-muted">Duke u lidhur…</p>;

  if (!session) {
    return (
      <LoginScreen
        config={config}
        notice={notice}
        onDismissNotice={() => setNotice(null)}
        onLogin={(s) => {
          setNotice(null);
          setSession(s);
        }}
      />
    );
  }
  return <Portal config={config} session={session} onEndSession={endSession} />;
}
