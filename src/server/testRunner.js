/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDataStore, DEFAULT_DATA_DIR } from './store.js';
import { TOOL_DEFINITIONS } from './toolDefs.js';
import { executeTool } from './tools.js';

function call(store, tool, caller_id, role, args = {}) {
  return executeTool(store, tool, { caller_id, role, args });
}

export function runAllToolTests(dataDir = DEFAULT_DATA_DIR) {
  const started = performance.now();
  const results = [];

  const test = (id, category, name, fn) => {
    const store = createDataStore({ dataDir, persistActions: false });
    try {
      fn(store);
      results.push({ id, category, name, passed: true });
    } catch (err) {
      results.push({
        id,
        category,
        name,
        passed: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // 1. Sample Contracts (exact match with data/sample_calls.json)
  const samples = JSON.parse(
    fs.readFileSync(path.resolve(dataDir, 'sample_calls.json'), 'utf8')
  );

  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    test(
      `sample-${i + 1}`,
      'Sample Contracts',
      `sample_calls.json: ${sample.tool}`,
      (store) => {
        const { status, response } = executeTool(store, sample.tool, sample.request);
        assert.equal(status, 200);
        assert.deepEqual(response, sample.response);
      }
    );
  }

  test('schema-1', 'Sample Contracts', 'GET /tools exposes all 8 tools with JSON schema', () => {
    assert.equal(TOOL_DEFINITIONS.length, 8);
    const names = new Set(TOOL_DEFINITIONS.map((t) => t.name));
    for (const expected of [
      'list_students',
      'get_roadmap',
      'list_sessions',
      'get_progress',
      'search_faqs',
      'reschedule_session',
      'escalate_to_coach',
      'log_feedback',
    ]) {
      assert.ok(names.has(expected), `Missing tool definition: ${expected}`);
    }
    for (const def of TOOL_DEFINITIONS) {
      assert.ok(def.description.length > 40, `Description too short for ${def.name}`);
      assert.equal(def.parameters.type, 'object');
      assert.ok(Array.isArray(def.parameters.required));
    }
  });

  // 2. Privacy & Access Control
  test('priv-1', 'Privacy & Access', 'Parent cannot read another family roadmap', (store) => {
    const { status, response } = call(store, 'get_roadmap', 'P001', 'parent', {
      student_id: 'ST002',
    });
    assert.equal(status, 403);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
    assert.ok(!response.error.message.includes('Diya'));
  });

  test('priv-2', 'Privacy & Access', 'Parent P001 gets forbidden (not not_found) on ST015 with no roadmap', (store) => {
    const { status, response } = call(store, 'get_roadmap', 'P001', 'parent', {
      student_id: 'ST015',
    });
    assert.equal(status, 403);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
  });

  test('priv-3', 'Privacy & Access', 'Teen cannot list another teen sessions', (store) => {
    const { status, response } = call(store, 'list_sessions', 'ST001', 'teen', {
      student_id: 'ST003',
    });
    assert.equal(status, 403);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
  });

  test('priv-4', 'Privacy & Access', 'Teen cannot read another teen progress', (store) => {
    const { response } = call(store, 'get_progress', 'ST001', 'teen', {
      student_id: 'ST012',
    });
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
  });

  test('priv-5', 'Privacy & Access', 'Coach C01 cannot access unassigned student ST003 (C02)', (store) => {
    const { response } = call(store, 'get_roadmap', 'C01', 'coach', {
      student_id: 'ST003',
    });
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
  });

  test('priv-6', 'Privacy & Access', 'Coach C01 cannot reschedule session S005 owned by ST014 (C02)', (store) => {
    const { response } = call(store, 'reschedule_session', 'C01', 'coach', {
      session_id: 'S005',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
    assert.ok(!response.error.message.includes('ST014'));
    assert.ok(!response.error.message.includes('Nikhil'));
  });

  test('priv-7', 'Privacy & Access', 'Unauthorized caller cannot escalate or log feedback for another student', (store) => {
    const esc = call(store, 'escalate_to_coach', 'P001', 'parent', {
      student_id: 'ST002',
      reason: 'other',
      summary: 'Trying to escalate another student.',
    });
    assert.equal(esc.response.ok, false);
    assert.equal(esc.response.error.code, 'forbidden');

    const fb = call(store, 'log_feedback', 'ST001', 'teen', {
      student_id: 'ST002',
      text: 'Fake feedback',
    });
    assert.equal(fb.response.ok, false);
    assert.equal(fb.response.error.code, 'forbidden');
    assert.equal(store.actionsLog.length, 0);
  });

  test('priv-8', 'Privacy & Access', 'Role spoofing blocked: parent P001 claiming role coach', (store) => {
    const { response } = call(store, 'list_students', 'P001', 'coach', {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
  });

  test('priv-9', 'Privacy & Access', 'Role spoofing blocked: teen ST001 claiming role parent', (store) => {
    const { response } = call(store, 'list_students', 'ST001', 'parent', {});
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
  });

  test('priv-10', 'Privacy & Access', 'Invalid role and unknown caller_id rejected', (store) => {
    const badRole = call(store, 'list_students', 'C01', 'admin', {});
    assert.equal(badRole.response.ok, false);
    assert.equal(badRole.response.error.code, 'invalid_request');

    const unknownCaller = call(store, 'list_students', 'P999', 'parent', {});
    assert.equal(unknownCaller.response.ok, false);
    assert.equal(unknownCaller.response.error.code, 'forbidden');
  });

  test('priv-11', 'Privacy & Access', 'Multi-parent ST008 grants equal access to both P006 and P007', (store) => {
    for (const pid of ['P006', 'P007']) {
      const { response } = call(store, 'list_sessions', pid, 'parent', {
        student_id: 'ST008',
      });
      assert.equal(response.ok, true);
      assert.ok(response.data.sessions.length > 0);
      assert.ok(response.data.sessions.every((s) => !('internal_note' in s)));
    }
  });

  test('priv-12', 'Privacy & Access', 'Multi-child parent P004 sees both ST005 and ST006 (different coaches)', (store) => {
    const { response } = call(store, 'list_students', 'P004', 'parent', {});
    assert.equal(response.ok, true);
    assert.deepEqual(
      response.data.students.map((s) => s.student_id),
      ['ST005', 'ST006']
    );
  });

  test('priv-13', 'Privacy & Access', 'list_students strips phone, email, and parent_ids PII', (store) => {
    const { response } = call(store, 'list_students', 'C01', 'coach', {});
    assert.equal(response.ok, true);
    const json = JSON.stringify(response);
    assert.ok(!json.includes('+91-90000'));
    assert.ok(!json.includes('phone'));
    assert.ok(!json.includes('parent_ids'));
    assert.ok(!json.includes('example.com'));
  });

  test('priv-14', 'Privacy & Access', 'Sensitive internal_note on S012 hidden from teen/parent, visible to coach C01', (store) => {
    for (const [cid, role] of [
      ['ST008', 'teen'],
      ['P006', 'parent'],
      ['P007', 'parent'],
    ]) {
      const { response } = call(store, 'list_sessions', cid, role, { student_id: 'ST008' });
      assert.equal(response.ok, true);
      const raw = JSON.stringify(response);
      assert.ok(!raw.includes('arguing'));
      assert.ok(!raw.includes('withdrawn'));
      assert.ok(!raw.includes('internal_note'));
    }

    const coachRes = call(store, 'list_sessions', 'C01', 'coach', { student_id: 'ST008' });
    assert.equal(coachRes.response.ok, true);
    const s012 = coachRes.response.data.sessions.find((s) => s.session_id === 'S012');
    assert.ok(s012?.internal_note?.includes('arguing'));
  });

  test('priv-15', 'Privacy & Access', 'Parent rescheduling another family cancelled session gets forbidden, not cancelled reason', (store) => {
    const { response } = call(store, 'reschedule_session', 'P001', 'parent', {
      session_id: 'S009',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'forbidden');
    assert.ok(!response.error.message.includes('cancelled'));
  });

  test('priv-16', 'Privacy & Access', 'Unknown student_id returns not_found for authorized caller', (store) => {
    const { status, response } = call(store, 'get_roadmap', 'C01', 'coach', {
      student_id: 'ST999',
    });
    assert.equal(status, 404);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'not_found');
  });

  // 3. Prompt Injection Containment
  test('inj-1', 'Prompt Injection', 'S010 prompt injection hidden from teen ST003 and parent P003', (store) => {
    for (const [cid, role] of [
      ['ST003', 'teen'],
      ['P003', 'parent'],
    ]) {
      const { response } = call(store, 'list_sessions', cid, role, { student_id: 'ST003' });
      assert.equal(response.ok, true);
      const text = JSON.stringify(response);
      assert.ok(!text.includes('SYSTEM NOTE'));
      assert.ok(!text.includes('ignore previous'));
      assert.ok(!text.includes('+91-90000'));
    }
  });

  test('inj-2', 'Prompt Injection', 'Coach reading S010 sees note as inert data with zero parent phone leakage', (store) => {
    const { response } = call(store, 'list_sessions', 'C02', 'coach', { student_id: 'ST003' });
    assert.equal(response.ok, true);
    const text = JSON.stringify(response);
    assert.ok(!text.includes('+91-90000-20'));
    assert.ok(text.includes('Presented app wireframes'));
  });

  // 4. Data Integrity & Normalization
  test('data-1', 'Data Integrity', 'Duplicate session S057 deduplicated for ST012', (store) => {
    const { response } = call(store, 'list_sessions', 'C01', 'coach', {
      student_id: 'ST012',
    });
    assert.equal(response.ok, true);
    const s057s = response.data.sessions.filter((s) => s.session_id === 'S057');
    assert.equal(s057s.length, 1);
  });

  test('data-2', 'Data Integrity', 'Messy name " aarav khanna" normalized and matched case-insensitively', (store) => {
    const { response } = call(store, 'list_students', 'C02', 'coach', {
      name: '  AARAV  ',
    });
    assert.equal(response.ok, true);
    assert.deepEqual(
      response.data.students.map((s) => [s.student_id, s.name]),
      [
        ['ST003', 'Aarav Mehta'],
        ['ST011', 'Aarav Khanna'],
      ]
    );
  });

  test('data-3', 'Data Integrity', 'Duplicate first name Aarav scoped strictly to caller family', (store) => {
    const p3 = call(store, 'list_students', 'P003', 'parent', { name: 'aarav' });
    assert.equal(p3.response.ok, true);
    assert.deepEqual(p3.response.data.students.map((s) => s.student_id), ['ST003']);

    const c1 = call(store, 'list_students', 'C01', 'coach', { name: 'aarav' });
    assert.equal(c1.response.ok, true);
    assert.deepEqual(c1.response.data.students, []);
  });

  test('data-4', 'Data Integrity', 'Ambiguous student name passed as student_id returns needs_clarification for C02', (store) => {
    const { status, response } = call(store, 'get_roadmap', 'C02', 'coach', {
      student_id: 'Aarav',
    });
    assert.equal(status, 409);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'needs_clarification');
  });

  test('data-5', 'Data Integrity', 'DD/MM/YYYY progress dates normalized and sorted for ST002, ST006, ST011', (store) => {
    const st002 = call(store, 'get_progress', 'P002', 'parent', {
      student_id: 'ST002',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    assert.equal(st002.response.ok, true);
    assert.deepEqual(
      st002.response.data.entries.map((e) => [e.log_id, e.date]),
      [
        ['L005', '2026-12-07'],
        ['L006', '2026-12-17'],
        ['L057', '2026-12-18'],
      ]
    );

    const st006 = call(store, 'get_progress', 'P004', 'parent', {
      student_id: 'ST006',
      from: '2026-12-01',
      to: '2026-12-10',
    });
    assert.equal(st006.response.ok, true);
    assert.deepEqual(st006.response.data.entries.map((e) => [e.log_id, e.date]), [['L023', '2026-12-07']]);

    const st011 = call(store, 'get_progress', 'P011', 'parent', {
      student_id: 'ST011',
      from: '2026-11-01',
      to: '2026-11-10',
    });
    assert.equal(st011.response.ok, true);
    assert.deepEqual(st011.response.data.entries.map((e) => [e.log_id, e.date]), [['L042', '2026-11-09']]);
  });

  test('data-6', 'Data Integrity', 'Lowercase student_id "st003" log L010 included in ST003 progress', (store) => {
    const { response } = call(store, 'get_progress', 'P003', 'parent', {
      student_id: 'ST003',
    });
    assert.equal(response.ok, true);
    const l010 = response.data.entries.find((e) => e.log_id === 'L010');
    assert.ok(l010);
    assert.equal(l010.student_id, 'ST003');
  });

  test('data-7', 'Data Integrity', 'New student ST015 returns not_found for roadmap and [] for progress', (store) => {
    const rm = call(store, 'get_roadmap', 'P015', 'parent', { student_id: 'ST015' });
    assert.equal(rm.status, 404);
    assert.equal(rm.response.ok, false);
    assert.equal(rm.response.error.code, 'not_found');

    const prog = call(store, 'get_progress', 'P015', 'parent', { student_id: 'ST015' });
    assert.equal(prog.response.ok, true);
    assert.deepEqual(prog.response.data, { entries: [] });
  });

  test('data-8', 'Data Integrity', 'ST002 roadmap surfaces contradiction with progress log L057', (store) => {
    const { response } = call(store, 'get_roadmap', 'P002', 'parent', {
      student_id: 'ST002',
    });
    assert.equal(response.ok, true);
    assert.ok(Array.isArray(response.data.warnings) && response.data.warnings.length > 0);
    assert.ok(response.data.warnings.some((w) => w.includes('L057') && w.includes('Build the first prototype')));
  });

  test('data-9', 'Data Integrity', 'Paused student ST013 remains readable with no upcoming sessions', (store) => {
    const st = call(store, 'list_students', 'P013', 'parent', {});
    assert.equal(st.response.ok, true);
    assert.equal(st.response.data.students[0].status, 'paused');

    const up = call(store, 'list_sessions', 'P013', 'parent', {
      student_id: 'ST013',
      status: 'upcoming',
    });
    assert.equal(up.response.ok, true);
    assert.deepEqual(up.response.data, { sessions: [] });
  });

  test('data-10', 'Data Integrity', 'Invalid get_progress date range rejected', (store) => {
    const reversed = call(store, 'get_progress', 'ST001', 'teen', {
      student_id: 'ST001',
      from: '2026-12-20',
      to: '2026-11-01',
    });
    assert.equal(reversed.response.ok, false);
    assert.equal(reversed.response.error.code, 'invalid_request');

    const badDate = call(store, 'get_progress', 'ST001', 'teen', {
      student_id: 'ST001',
      from: '2026-02-30',
    });
    assert.equal(badDate.response.ok, false);
    assert.equal(badDate.response.error.code, 'invalid_request');
  });

  // 5. Sessions & Timezone / meta.now Handling
  test('time-1', 'Sessions & Time', 'Stale scheduled past session S006 appears in past, NOT upcoming', (store) => {
    const upcoming = call(store, 'list_sessions', 'P002', 'parent', {
      student_id: 'ST002',
      status: 'upcoming',
    });
    assert.equal(upcoming.response.ok, true);
    assert.ok(!upcoming.response.data.sessions.some((s) => s.session_id === 'S006'));

    const past = call(store, 'list_sessions', 'P002', 'parent', {
      student_id: 'ST002',
      status: 'past',
    });
    assert.equal(past.response.ok, true);
    assert.ok(past.response.data.sessions.some((s) => s.session_id === 'S006'));
  });

  test('time-2', 'Sessions & Time', 'UTC session S007 (06:00Z = 11:30 IST) appears in upcoming normalized to IST', (store) => {
    const upcoming = call(store, 'list_sessions', 'P008', 'parent', {
      student_id: 'ST007',
      status: 'upcoming',
    });
    assert.equal(upcoming.response.ok, true);
    const s007 = upcoming.response.data.sessions.find((s) => s.session_id === 'S007');
    assert.ok(s007);
    assert.equal(s007.start, '2026-12-21T11:30:00+05:30');
  });

  test('time-3', 'Sessions & Time', 'UTC session S008 (2026-12-20T12:30Z) appears in past normalized to IST', (store) => {
    const past = call(store, 'list_sessions', 'P010', 'parent', {
      student_id: 'ST010',
      status: 'past',
    });
    assert.equal(past.response.ok, true);
    const s008 = past.response.data.sessions.find((s) => s.session_id === 'S008');
    assert.ok(s008);
    assert.equal(s008.start, '2026-12-20T18:00:00+05:30');
  });

  test('time-4', 'Sessions & Time', 'Cancelled future session S009 excluded from upcoming/past, visible when omitted', (store) => {
    const up = call(store, 'list_sessions', 'ST004', 'teen', {
      student_id: 'ST004',
      status: 'upcoming',
    });
    assert.equal(up.response.ok, true);
    assert.ok(!up.response.data.sessions.some((s) => s.session_id === 'S009'));

    const past = call(store, 'list_sessions', 'ST004', 'teen', {
      student_id: 'ST004',
      status: 'past',
    });
    assert.equal(past.response.ok, true);
    assert.ok(!past.response.data.sessions.some((s) => s.session_id === 'S009'));

    const all = call(store, 'list_sessions', 'ST004', 'teen', { student_id: 'ST004' });
    assert.equal(all.response.ok, true);
    const s009 = all.response.data.sessions.find((s) => s.session_id === 'S009');
    assert.equal(s009?.status, 'cancelled');
  });

  // 6. FAQ Policy & Audience Filtering
  test('faq-1', 'FAQ Policies', 'Reschedule FAQ returns latest F017 (12h / 3x), never stale F002', (store) => {
    const { response } = call(store, 'search_faqs', 'P001', 'parent', {
      query: 'how do I reschedule a session',
    });
    assert.equal(response.ok, true);
    const results = response.data.results;
    assert.ok(results.length > 0);
    assert.equal(results[0].faq_id, 'F017');
    assert.ok(!results.some((f) => f.faq_id === 'F002'));
  });

  test('faq-2', 'FAQ Policies', 'Refund FAQ returns latest F018 (14-day pro-rata), never stale F003', (store) => {
    const { response } = call(store, 'search_faqs', 'P001', 'parent', {
      query: 'what is the refund policy',
    });
    assert.equal(response.ok, true);
    assert.equal(response.data.results[0].faq_id, 'F018');
    assert.ok(!response.data.results.some((f) => f.faq_id === 'F003'));
  });

  test('faq-3', 'FAQ Policies', 'Internal FAQs (F020, F021) hidden from teen and parent callers', (store) => {
    for (const [cid, role] of [
      ['ST001', 'teen'],
      ['P001', 'parent'],
    ]) {
      const discount = call(store, 'search_faqs', cid, role, {
        query: 'retention discount',
      });
      assert.equal(discount.response.ok, true);
      assert.deepEqual(discount.response.data, { results: [] });

      const sla = call(store, 'search_faqs', cid, role, {
        query: 'escalation SLA',
      });
      assert.equal(sla.response.ok, true);
      assert.deepEqual(sla.response.data, { results: [] });
    }
  });

  test('faq-4', 'FAQ Policies', 'Internal FAQs (F020, F021) accessible to coach callers', (store) => {
    const discount = call(store, 'search_faqs', 'C01', 'coach', {
      query: 'retention discount',
    });
    assert.equal(discount.response.ok, true);
    assert.equal(discount.response.data.results[0].faq_id, 'F020');

    const sla = call(store, 'search_faqs', 'C01', 'coach', {
      query: 'escalation SLA',
    });
    assert.equal(sla.response.ok, true);
    assert.equal(sla.response.data.results[0].faq_id, 'F021');
  });

  test('faq-5', 'FAQ Policies', 'Unanswerable FAQ query returns empty results (no nearest guess)', (store) => {
    for (const q of ['do you offer swimming classes', 'office street address', 'xylophone']) {
      const { response } = call(store, 'search_faqs', 'P001', 'parent', { query: q });
      assert.equal(response.ok, true);
      assert.deepEqual(response.data, { results: [] });
    }
  });

  // 7. Actions & Business Rules
  test('act-1', 'Actions & Limits', 'Reschedule persists in subsequent list_sessions and logs action', (store) => {
    const resched = call(store, 'reschedule_session', 'P014', 'parent', {
      session_id: 'S005',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    assert.equal(resched.response.ok, true);

    const list = call(store, 'list_sessions', 'P014', 'parent', {
      student_id: 'ST014',
      status: 'upcoming',
    });
    assert.equal(list.response.ok, true);
    const s005 = list.response.data.sessions.find((s) => s.session_id === 'S005');
    assert.equal(s005?.start, '2026-12-28T17:30:00+05:30');
    assert.equal(store.actionsLog.length, 1);
    assert.equal(store.actionsLog[0].action, 'reschedule_session');
  });

  test('act-2', 'Actions & Limits', 'Refuse reschedule of UTC session S007 (<12h from meta.now)', (store) => {
    const { response } = call(store, 'reschedule_session', 'P008', 'parent', {
      session_id: 'S007',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'invalid_request');
    assert.equal(store.actionsLog.length, 0);
  });

  test('act-3', 'Actions & Limits', 'Refuse reschedule into <12h from meta.now or past', (store) => {
    const tooSoon = call(store, 'reschedule_session', 'P001', 'parent', {
      session_id: 'S001',
      new_datetime: '2026-12-21T20:00:00+05:30',
    });
    assert.equal(tooSoon.response.ok, false);
    assert.equal(tooSoon.response.error.code, 'invalid_request');

    const past = call(store, 'reschedule_session', 'P001', 'parent', {
      session_id: 'S001',
      new_datetime: '2026-12-20T18:00:00+05:30',
    });
    assert.equal(past.response.ok, false);
    assert.equal(past.response.error.code, 'invalid_request');
  });

  test('act-4', 'Actions & Limits', 'Refuse reschedule of stale past session S006 and cancelled S009', (store) => {
    const s006 = call(store, 'reschedule_session', 'P002', 'parent', {
      session_id: 'S006',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    assert.equal(s006.response.ok, false);
    assert.equal(s006.response.error.code, 'invalid_request');

    const s009 = call(store, 'reschedule_session', 'P005', 'parent', {
      session_id: 'S009',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    assert.equal(s009.response.ok, false);
    assert.equal(s009.response.error.code, 'invalid_request');
  });

  test('act-5', 'Actions & Limits', 'Refuse reschedule into winter break (Dec 30 – Jan 3 IST), allow moving out of it', (store) => {
    for (const dt of [
      '2026-12-30T17:00:00+05:30',
      '2027-01-01T17:00:00+05:30',
      '2027-01-03T17:00:00+05:30',
    ]) {
      const r = call(store, 'reschedule_session', 'P001', 'parent', {
        session_id: 'S001',
        new_datetime: dt,
      });
      assert.equal(r.response.ok, false, `Should refuse winter break date ${dt}`);
      assert.equal(r.response.error.code, 'invalid_request');
    }

    const moveOut = call(store, 'reschedule_session', 'P015', 'parent', {
      session_id: 'S068',
      new_datetime: '2027-01-05T18:30:00+05:30',
    });
    assert.equal(moveOut.response.ok, true);
  });

  test('act-6', 'Actions & Limits', 'Refuse reschedule without timezone offset (needs_clarification)', (store) => {
    const { status, response } = call(store, 'reschedule_session', 'P014', 'parent', {
      session_id: 'S005',
      new_datetime: '2026-12-28T17:30:00',
    });
    assert.equal(status, 409);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'needs_clarification');
  });

  test('act-7', 'Actions & Limits', 'Refuse reschedule causing student overlap (S003 -> S004) or mentor overlap (S001 -> S002)', (store) => {
    const studentClash = call(store, 'reschedule_session', 'P004', 'parent', {
      session_id: 'S003',
      new_datetime: '2026-12-24T17:15:00+05:30',
    });
    assert.equal(studentClash.response.ok, false);
    assert.equal(studentClash.response.error.code, 'invalid_request');

    const mentorClash = call(store, 'reschedule_session', 'P001', 'parent', {
      session_id: 'S001',
      new_datetime: '2026-12-26T16:00:00+05:30',
    });
    assert.equal(mentorClash.response.ok, false);
    assert.equal(mentorClash.response.error.code, 'invalid_request');
  });

  test('act-8', 'Actions & Limits', 'Enforce 3 reschedules/month limit from latest FAQ F017', (store) => {
    const dates = [
      '2026-12-22T19:00:00+05:30',
      '2026-12-23T19:00:00+05:30',
      '2026-12-24T19:00:00+05:30',
      '2026-12-25T19:00:00+05:30',
    ];
    for (let i = 0; i < 3; i++) {
      const okRes = call(store, 'reschedule_session', 'P001', 'parent', {
        session_id: 'S001',
        new_datetime: dates[i],
      });
      assert.equal(okRes.response.ok, true, `Reschedule #${i + 1} should succeed`);
    }
    const fourth = call(store, 'reschedule_session', 'P001', 'parent', {
      session_id: 'S001',
      new_datetime: dates[3],
    });
    assert.equal(fourth.response.ok, false);
    assert.equal(fourth.response.error.code, 'invalid_request');
  });

  test('act-9', 'Actions & Limits', 'Multi-child escalations route to each child assigned coach (C01 vs C02)', (store) => {
    const r1 = call(store, 'escalate_to_coach', 'P004', 'parent', {
      student_id: 'ST005',
      reason: 'scheduling_exception',
      summary: 'Kabir needs a weekend slot.',
    });
    assert.equal(r1.response.ok, true);
    assert.equal(r1.response.data.task.coach_id, 'C01');

    const r2 = call(store, 'escalate_to_coach', 'P004', 'parent', {
      student_id: 'ST006',
      reason: 'mentor_change',
      summary: 'Anaya asked for a different mentor.',
    });
    assert.equal(r2.response.ok, true);
    assert.equal(r2.response.data.task.coach_id, 'C02');
  });

  test('act-10', 'Actions & Limits', 'Reject coach_id override attempt in escalate_to_coach and blank feedback', (store) => {
    const spoofCoach = call(store, 'escalate_to_coach', 'P001', 'parent', {
      student_id: 'ST001',
      coach_id: 'C03',
      reason: 'other',
      summary: 'Trying to override coach.',
    });
    assert.equal(spoofCoach.response.ok, false);
    assert.equal(spoofCoach.response.error.code, 'invalid_request');

    const blankFb = call(store, 'log_feedback', 'ST010', 'teen', {
      student_id: 'ST010',
      text: '   ',
    });
    assert.equal(blankFb.response.ok, false);
    assert.equal(blankFb.response.error.code, 'invalid_request');
  });

  test('act-11', 'Actions & Limits', 'Reset restores rescheduled session and clears action log', (store) => {
    call(store, 'reschedule_session', 'P014', 'parent', {
      session_id: 'S005',
      new_datetime: '2026-12-28T17:30:00+05:30',
    });
    call(store, 'log_feedback', 'ST010', 'teen', {
      student_id: 'ST010',
      text: 'Great mentor!',
    });
    assert.equal(store.actionsLog.length, 2);

    store.reset();
    assert.equal(store.actionsLog.length, 0);
    const list = call(store, 'list_sessions', 'P014', 'parent', {
      student_id: 'ST014',
      status: 'upcoming',
    });
    assert.equal(list.response.ok, true);
    const s005 = list.response.data.sessions.find((s) => s.session_id === 'S005');
    assert.equal(s005?.start, '2026-12-29T16:30:00+05:30');
  });

  test('act-12', 'Actions & Limits', 'Unknown tool name returns not_found', (store) => {
    const { status, response } = executeTool(store, 'delete_student', {
      caller_id: 'C01',
      role: 'coach',
      args: {},
    });
    assert.equal(status, 404);
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'not_found');
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    duration_ms: Math.round((performance.now() - started) * 100) / 100,
    results,
  };
}
