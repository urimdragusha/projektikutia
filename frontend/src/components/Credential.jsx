import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { verifyLink } from '../lib/credential.js';
import { etherscanTx } from '../lib/wallet.js';
import { shortAddress } from '../lib/format.js';
import { Chip } from './ui.jsx';

/** Statusi i vërtetimit të një note: nënshkruar (EIP-712), ankoruar on-chain dhe regjistruar në Compellio Registry. */
export function ProofBadge({ grade }) {
  const proof = grade?.proof;
  if (!proof) return grade?.value != null ? <Chip>Pa nënshkrim</Chip> : null;
  const reg = proof.registry;
  if (!reg) return <ChainBadge proof={proof} />;
  return (
    <span className="inline-flex flex-wrap gap-1">
      <ChainBadge proof={proof} />
      <span title={`${reg.tarId ?? `receipt ${reg.receipt}`} · v${reg.version ?? '?'}${reg.checksum ? ` · ${reg.checksum}` : ''}`}>
        <Chip tone={reg.mock ? 'info' : 'ok'}>Compellio TAR v{reg.version ?? '?'}{reg.mock ? ' (mock)' : ''}</Chip>
      </span>
    </span>
  );
}

function ChainBadge({ proof }) {
  if (proof.seed) return <Chip tone="ok">Nënshkruar ✓</Chip>;
  if (!proof.txHash) return <Chip tone="warn">Nënshkruar · pa ankorim</Chip>;
  if (proof.mock) return <Chip tone="info">Ankoruar (mock)</Chip>;
  return (
    <a href={etherscanTx(proof.txHash)} target="_blank" rel="noreferrer noopener" title={proof.txHash}>
      <Chip tone="ok">Ankoruar on-chain ↗</Chip>
    </a>
  );
}

/** Dritare me link + QR që studenti ia jep kujtdo për verifikim publik të notës. */
export function ShareDialog({ course, onClose }) {
  const link = verifyLink(course.credential);
  const [qr, setQr] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(link, { width: 240, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => alive && setQr(url))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [link]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard i bllokuar — linku shfaqet më poshtë për kopjim manual */
    }
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-ink/40 px-4" role="dialog" aria-modal="true" aria-label="Ndaj notën">
      <div className="card w-full max-w-md p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl">Ndaj notën</h2>
            <p className="mt-1 text-sm text-muted">
              {course.name} · nota {course.grade.value}
            </p>
          </div>
          <button onClick={onClose} className="text-xl leading-none text-muted hover:text-ink" aria-label="Mbyll">
            ×
          </button>
        </div>

        <div className="mt-5 flex justify-center">
          {qr ? <img src={qr} width={240} height={240} alt="QR kod për verifikimin e notës" /> : <p className="py-16 text-sm text-muted">Duke krijuar QR…</p>}
        </div>

        <p className="mt-4 text-sm text-muted">
          Kushdo që e hap këtë link ose skanon QR-në verifikon nëse nota është nënshkruar nga profesori, regjistruar në Compellio Registry dhe ankoruar në blockchain. Linku nuk
          përmban emrin tënd.
        </p>
        <input readOnly value={link} onFocus={(e) => e.target.select()} className="select mt-3 w-full font-mono text-xs" aria-label="Linku i verifikimit" />

        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={copy}>
            {copied ? 'U kopjua ✓' : 'Kopjo linkun'}
          </button>
          <a className="btn btn-secondary" href={link} target="_blank" rel="noreferrer noopener">
            Hap faqen e verifikimit
          </a>
        </div>
        <p className="addr mt-4">Nënshkruesi: {shortAddress(course.grade.by)}</p>
      </div>
    </div>
  );
}
