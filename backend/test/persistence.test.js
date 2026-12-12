import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { EncryptedFile, decryptJson, encryptJson } from '../src/services/encryptedStorage.js';
import { SemsStore } from '../src/services/semsStore.js';
import { DEMO_PROFESSOR, DEMO_STUDENT } from '../src/demoWallets.js';

const key = () => randomBytes(32).toString('hex');

describe('DAR — ruajtje e enkriptuar (AES-256-GCM)', () => {
  test('enkriptim/dekriptim, çelës i gabuar dhe skedar i ndryshuar dështojnë', () => {
    const k = key();
    const blob = encryptJson({ a: 1, emri: 'Arbër' }, k);
    assert.ok(!blob.toString('utf8').includes('Arbër'), 'asnjë tekst i qartë në skedar');
    assert.deepEqual(decryptJson(blob, k), { a: 1, emri: 'Arbër' });
    assert.throws(() => decryptJson(blob, key()), /Dekriptimi dështoi/);
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 1;
    assert.throws(() => decryptJson(tampered, k), /Dekriptimi dështoi/);
    assert.throws(() => decryptJson(Buffer.from('jo-sems'), k), /formatin SEMS DAR/);
  });

  test('notat, paraqitjet dhe provat mbijetojnë rinisjen; skedari është i enkriptuar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sems-dar-'));
    try {
      const k = key();
      const file = join(dir, 'sems.dar');
      const first = new SemsStore({ storage: new EncryptedFile({ path: file, key: k }) });
      first.setRegistration(DEMO_STUDENT, 'PR', true);
      const digest = '0x' + 'ab'.repeat(32);
      first.setGrade(1, 9, DEMO_PROFESSOR, { student: DEMO_STUDENT, digest, signature: '0x' + '11'.repeat(65), timestamp: 1790000000, txHash: '0x' + 'cd'.repeat(32), mock: true, anchoredAt: '2026-12-06T21:00:00.000Z' });
      first.addLecture();

      const raw = readFileSync(file);
      assert.ok(!raw.toString('latin1').includes('Krasniqi'), 'emrat nuk duken në skedar');

      const second = new SemsStore({ storage: new EncryptedFile({ path: file, key: k }) });
      const bc = second.studentView(DEMO_STUDENT).courses.find((c) => c.code === 'PR');
      assert.equal(bc.grade.value, 9);
      assert.equal(bc.registered, true);
      assert.equal(bc.credential.grade, 9);
      assert.equal(second.digestUsed(digest), true, 'replay-i vazhdon të bllokohet pas rinisjes');
      assert.equal(second.professorView().lectures.length, first.professorView().lectures.length);
      assert.deepEqual(second.proofs().map((p) => p.digest), [digest]);

      assert.throws(() => new SemsStore({ storage: new EncryptedFile({ path: file, key: key() }) }), /Dekriptimi dështoi/);
      writeFileSync(file, Buffer.concat([raw.subarray(0, raw.length - 1), Buffer.from([raw[raw.length - 1] ^ 1])]));
      assert.throws(() => new SemsStore({ storage: new EncryptedFile({ path: file, key: k }) }), /Dekriptimi dështoi/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
