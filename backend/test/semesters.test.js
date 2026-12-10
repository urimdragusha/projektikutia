import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SemsStore, semestersFor } from '../src/services/semsStore.js';
import { URIM_STUDENT } from '../src/demoWallets.js';

test('semestrat: student i vitit 2024 → semestri aktual V (2026/2027), historiku IV→I', () => {
  const { current, history } = semestersFor('2024-0163');
  assert.equal(current.label, 'Semestri i pestë (V)-Baçelor');
  assert.equal(current.year, '2026/2027');
  assert.equal(current.registeredAt, '2026-09-21');
  assert.deepEqual(history.map((s) => [s.label, s.year, s.registeredAt]), [
    ['Semestri i katërt (IV)-Baçelor', '2025/2026', '2026-02-16'],
    ['Semestri i tretë (III)-Baçelor', '2025/2026', '2025-09-16'],
    ['Semestri i dytë (II)-Baçelor', '2024/2025', '2025-02-10'],
    ['Semestri i parë (I)-Baçelor', '2024/2025', '2024-09-04'],
  ]);
});

test('semestrat: student i ri (2026) ka vetëm semestrin e parë, pa historik', () => {
  const { current, history } = semestersFor('2026-0001');
  assert.equal(current.number, 1);
  assert.equal(history.length, 0);
});

test('pamja e studentit përfshin semestrat', () => {
  const view = new SemsStore().studentView(URIM_STUDENT);
  assert.equal(view.semesters.current.number, 5);
  assert.equal(view.semesters.history.length, 4);
});
