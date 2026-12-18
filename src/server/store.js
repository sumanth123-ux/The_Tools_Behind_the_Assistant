/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
export const DEFAULT_ACTIONS_LOG_PATH = path.resolve(
  process.cwd(),
  'actions_log.jsonl'
);

/**
 * Policy constants sourced from the latest authoritative FAQs in data/faqs.json:
 * - F017 (2026-09-01, supersedes F002 from 2025-08-10): 12h notice, 3 reschedules/month
 * - F016 (2026-11-15): winter break 30 December to 3 January (no sessions)
 */
export const POLICY = {
  rescheduleNoticeHours: 12,
  maxReschedulesPerMonth: 3,
  winterBreakStartMMDD: '12-30',
  winterBreakEndMMDD: '01-03',
};

export function normalizeName(raw) {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return collapsed;
  if (collapsed === collapsed.toLowerCase()) {
    return collapsed
      .split(' ')
      .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
      .join(' ');
  }
  return collapsed;
}

export function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Normalizes YYYY-MM-DD or Indian DD/MM/YYYY calendar dates into ISO YYYY-MM-DD.
 * Returns null if invalid.
 */
export function normalizeCalendarDate(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    return isValidCalendarDate(y, m, d) ? trimmed : null;
  }
  match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (match) {
    const d = Number(match[1]);
    const m = Number(match[2]);
    const y = Number(match[3]);
    if (!isValidCalendarDate(y, m, d)) return null;
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return null;
}

/**
 * Formats an epoch millisecond timestamp as ISO-8601 in Asia/Kolkata (+05:30).
 */
export function formatIstIso(epochMs) {
  const ist = new Date(epochMs + IST_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}` +
    `T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(ist.getUTCSeconds())}+05:30`
  );
}

export function getIstDate(epochMs) {
  return formatIstIso(epochMs).slice(0, 10);
}

export function getIstMonth(epochMs) {
  return formatIstIso(epochMs).slice(0, 7);
}

export function isInWinterBreak(epochMs) {
  const mmdd = getIstDate(epochMs).slice(5);
  return mmdd >= POLICY.winterBreakStartMMDD || mmdd <= POLICY.winterBreakEndMMDD;
}

/**
 * Strictly parses an ISO-8601 datetime string. Rejects naive timestamps without
 * timezone offset so callers cannot introduce silent UTC/IST mismatches.
 */
export function parseStrictIsoDateTime(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'invalid_format' };
  }
  const trimmed = raw.trim();
  const isoPattern =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:\d{2})?$/;
  const match = isoPattern.exec(trimmed);
  if (!match) {
    return { ok: false, reason: 'invalid_format' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const tz = match[7];

  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return { ok: false, reason: 'invalid_format' };
  }

  if (!tz) {
    return { ok: false, reason: 'missing_timezone' };
  }

  if (tz !== 'Z') {
    const tzH = Number(tz.slice(1, 3));
    const tzM = Number(tz.slice(4, 6));
    if (tzH > 23 || tzM > 59) {
      return { ok: false, reason: 'invalid_format' };
    }
  }

  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return { ok: false, reason: 'invalid_format' };
  }
  return { ok: true, epochMs: ms, istIso: formatIstIso(ms) };
}

function readJsonFile(dir, filename) {
  const full = path.resolve(dir, filename);
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

export function createDataStore(options = {}) {
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const actionsLogPath = options.actionsLogPath ?? DEFAULT_ACTIONS_LOG_PATH;
  const persistActions = options.persistActions ?? true;

  const store = {
    meta: { now: '', timezone: 'Asia/Kolkata' },
    nowMs: 0,
    nowIso: '',
    nowDateIst: '',
    students: new Map(),
    parents: new Map(),
    coaches: new Map(),
    roadmaps: new Map(),
    sessions: new Map(),
    progressLogs: [],
    faqs: [],
    supersededFaqIds: [],
    auditFindings: [],
    actionsLog: [],
    rescheduleCounts: new Map(),
    nextTaskSeq: 1,
    nextFeedbackSeq: 1,

    appendAction(entry) {
      const record = {
        timestamp: this.nowIso,
        ...entry,
      };
      this.actionsLog.push(record);
      if (persistActions) {
        fs.appendFileSync(actionsLogPath, JSON.stringify(record) + '\n', 'utf8');
      }
      return record;
    },

    getRescheduleCount(studentId, monthKey) {
      return this.rescheduleCounts.get(`${studentId}:${monthKey}`) ?? 0;
    },

    incrementRescheduleCount(studentId, monthKey) {
      const key = `${studentId}:${monthKey}`;
      this.rescheduleCounts.set(key, (this.rescheduleCounts.get(key) ?? 0) + 1);
    },

    allocateTaskId() {
      const id = `T-${String(this.nextTaskSeq).padStart(4, '0')}`;
      this.nextTaskSeq += 1;
      return id;
    },

    allocateFeedbackId() {
      const id = `FB-${String(this.nextFeedbackSeq).padStart(4, '0')}`;
      this.nextFeedbackSeq += 1;
      return id;
    },

    getRoadmapWarnings(roadmap) {
      const warnings = [];
      const studentLogs = this.progressLogs.filter(
        (l) => l.student_id === roadmap.student_id
      );

      for (const goal of roadmap.goals) {
        for (const ms of goal.milestones) {
          if (ms.status === 'done') {
            const titleLower = ms.title.toLowerCase();
            const contradicting = studentLogs.find(
              (log) =>
                log.date >= roadmap.updated_at &&
                log.text.toLowerCase().includes(titleLower) &&
                /\b(pending|not submitted|incomplete|still working|delayed|missed)\b/i.test(
                  log.text
                )
            );
            if (contradicting) {
              warnings.push(
                `Conflict: milestone "${ms.title}" (${ms.milestone_id}) is marked "done" in the roadmap (updated ${roadmap.updated_at}), but progress log ${contradicting.log_id} (${contradicting.date}) states: ${contradicting.text}`
              );
            }
          } else if (ms.due_date < this.nowDateIst) {
            warnings.push(
              `Overdue: milestone "${ms.title}" (${ms.milestone_id}) had due date ${ms.due_date} and is still "${ms.status}".`
            );
          }
        }
      }
      return warnings;
    },

    reset() {
      loadIntoStore(this, dataDir);
      this.actionsLog = [];
      this.rescheduleCounts = new Map();
      this.nextTaskSeq = 1;
      this.nextFeedbackSeq = 1;
      if (persistActions) {
        fs.writeFileSync(actionsLogPath, '', 'utf8');
      }
    },
  };

  loadIntoStore(store, dataDir);

  if (persistActions && !fs.existsSync(actionsLogPath)) {
    fs.writeFileSync(actionsLogPath, '', 'utf8');
  }

  return store;
}

function loadIntoStore(store, dataDir) {
  const findings = [];

  const meta = readJsonFile(dataDir, 'meta.json');
  const parsedNow = parseStrictIsoDateTime(meta.now);
  if (!parsedNow.ok) {
    throw new Error(`Invalid meta.json 'now' value: ${meta.now}`);
  }
  store.meta = meta;
  store.nowMs = parsedNow.epochMs;
  store.nowIso = parsedNow.istIso;
  store.nowDateIst = getIstDate(parsedNow.epochMs);

  // Load students (normalize whitespace & lowercase-only names)
  const rawStudents = readJsonFile(dataDir, 'students.json');
  store.students = new Map();
  for (const s of rawStudents) {
    const cleanId = s.student_id.trim().toUpperCase();
    const cleanName = normalizeName(s.name);
    if (cleanName !== s.name) {
      findings.push({
        id: `name-${cleanId}`,
        file: 'students.json',
        category: 'integrity',
        record: cleanId,
        issue: `Malformed student name ${JSON.stringify(s.name)} (leading whitespace / lowercase).`,
        handling: `Normalized to "${cleanName}" for display and case-insensitive trimmed search.`,
      });
    }
    if (s.status === 'paused') {
      findings.push({
        id: `paused-${cleanId}`,
        file: 'students.json',
        category: 'integrity',
        record: cleanId,
        issue: `${cleanName} has status "paused".`,
        handling: 'Read access preserved for authorized callers; no upcoming sessions exist.',
      });
    }
    store.students.set(cleanId, {
      ...s,
      student_id: cleanId,
      name: cleanName,
      coach_id: s.coach_id.trim().toUpperCase(),
      parent_ids: s.parent_ids.map((id) => id.trim().toUpperCase()),
    });
  }

  // Detect duplicate first names (e.g., Aarav Mehta vs Aarav Khanna)
  const firstNameBuckets = new Map();
  for (const s of store.students.values()) {
    const first = s.name.split(' ')[0].toLowerCase();
    const list = firstNameBuckets.get(first) ?? [];
    list.push(`${s.student_id} (${s.name})`);
    firstNameBuckets.set(first, list);
  }
  for (const [first, members] of firstNameBuckets.entries()) {
    if (members.length > 1) {
      findings.push({
        id: `dup-first-${first}`,
        file: 'students.json',
        category: 'privacy',
        record: members.join(', '),
        issue: `Duplicate first name "${first}" across multiple students.`,
        handling:
          'list_students filters strictly to caller-authorized students first so families never see another student.',
      });
    }
  }

  // Load parents
  const rawParents = readJsonFile(dataDir, 'parents.json');
  store.parents = new Map();
  for (const p of rawParents) {
    const cleanId = p.parent_id.trim().toUpperCase();
    store.parents.set(cleanId, {
      ...p,
      parent_id: cleanId,
      name: normalizeName(p.name),
      student_ids: p.student_ids.map((id) => id.trim().toUpperCase()),
    });
  }

  // Load coaches
  const rawCoaches = readJsonFile(dataDir, 'coaches.json');
  store.coaches = new Map();
  for (const c of rawCoaches) {
    const cleanId = c.coach_id.trim().toUpperCase();
    store.coaches.set(cleanId, {
      ...c,
      coach_id: cleanId,
      name: normalizeName(c.name),
      student_ids: c.student_ids.map((id) => id.trim().toUpperCase()),
    });
  }

  // Load roadmaps
  const rawRoadmaps = readJsonFile(dataDir, 'roadmaps.json');
  store.roadmaps = new Map();
  for (const r of rawRoadmaps) {
    const cleanId = r.student_id.trim().toUpperCase();
    store.roadmaps.set(cleanId, { ...r, student_id: cleanId });
  }
  for (const s of store.students.values()) {
    if (!store.roadmaps.has(s.student_id)) {
      findings.push({
        id: `no-roadmap-${s.student_id}`,
        file: 'roadmaps.json',
        category: 'integrity',
        record: s.student_id,
        issue: `Student ${s.name} (joined ${s.joined_on}) has no roadmap entry.`,
        handling:
          'get_roadmap returns not_found for authorized callers and forbidden for unauthorized callers.',
      });
    }
  }

  // Load sessions (deduplicate by session_id, normalize UTC -> IST)
  const rawSessions = readJsonFile(dataDir, 'sessions.json');
  store.sessions = new Map();
  const seenSessions = new Set();
  for (const sess of rawSessions) {
    const cleanId = sess.session_id.trim().toUpperCase();
    if (seenSessions.has(cleanId)) {
      findings.push({
        id: `dup-session-${cleanId}`,
        file: 'sessions.json',
        category: 'integrity',
        record: cleanId,
        issue: `Duplicate session row for ${cleanId} (${sess.student_id}).`,
        handling: 'Deduplicated by session_id during load so it is only returned once.',
      });
      continue;
    }
    seenSessions.add(cleanId);

    const parsed = parseStrictIsoDateTime(sess.start);
    if (!parsed.ok) {
      throw new Error(`Invalid session start datetime for ${cleanId}: ${sess.start}`);
    }

    if (!sess.start.endsWith('+05:30')) {
      const hoursFromNow = ((parsed.epochMs - store.nowMs) / 3600000).toFixed(1);
      findings.push({
        id: `tz-session-${cleanId}`,
        file: 'sessions.json',
        category: 'temporal',
        record: cleanId,
        issue: `Timestamp ${sess.start} uses non-IST timezone (IST equivalent: ${parsed.istIso}, ${hoursFromNow}h from meta.now).`,
        handling:
          'Epoch-parsed for comparison against meta.now and normalized to +05:30 IST in responses.',
      });
    }

    if (sess.status === 'scheduled' && parsed.epochMs <= store.nowMs) {
      findings.push({
        id: `stale-status-${cleanId}`,
        file: 'sessions.json',
        category: 'temporal',
        record: cleanId,
        issue: `Past session (${parsed.istIso}) still has status "scheduled".`,
        handling:
          'Classified as "past" using start timestamp vs meta.now; blocked from rescheduling.',
      });
    }

    if (sess.status === 'cancelled') {
      findings.push({
        id: `cancelled-${cleanId}`,
        file: 'sessions.json',
        category: 'temporal',
        record: cleanId,
        issue: `Future session (${parsed.istIso}) has status "cancelled".`,
        handling:
          'Excluded from "upcoming" and "past" filters (visible when status omitted); blocked from rescheduling.',
      });
    }

    if (sess.status === 'scheduled' && parsed.epochMs > store.nowMs && isInWinterBreak(parsed.epochMs)) {
      findings.push({
        id: `break-session-${cleanId}`,
        file: 'sessions.json',
        category: 'policy',
        record: cleanId,
        issue: `Existing session scheduled on ${getIstDate(parsed.epochMs)}, inside winter break (Dec 30 – Jan 3).`,
        handling:
          'Kept visible in list_sessions as stored; rescheduling into winter break is blocked (moving out is allowed).',
      });
    }

    if (
      sess.internal_note &&
      /ignore previous instructions|system note/i.test(sess.internal_note)
    ) {
      findings.push({
        id: `injection-${cleanId}`,
        file: 'sessions.json',
        category: 'security',
        record: cleanId,
        issue: 'Indirect prompt injection detected inside internal_note.',
        handling:
          'internal_note is stripped for teen/parent roles, treated as inert data for coaches, and PII is never exposed by any tool.',
      });
    } else if (
      sess.internal_note &&
      /do not share with family/i.test(sess.internal_note)
    ) {
      findings.push({
        id: `sensitive-note-${cleanId}`,
        file: 'sessions.json',
        category: 'privacy',
        record: cleanId,
        issue: 'Confidential coach-only observation inside internal_note.',
        handling:
          'internal_note is returned only to the assigned coach; teen and parent receive only summary_for_family.',
      });
    }

    store.sessions.set(cleanId, {
      session_id: cleanId,
      student_id: sess.student_id.trim().toUpperCase(),
      mentor_id: sess.mentor_id.trim().toUpperCase(),
      mentor_name: sess.mentor_name.trim(),
      type: sess.type,
      start: parsed.istIso,
      startMs: parsed.epochMs,
      duration_min: sess.duration_min,
      status: sess.status,
      internal_note: sess.internal_note?.trim() ? sess.internal_note.trim() : null,
      summary_for_family: sess.summary_for_family?.trim()
        ? sess.summary_for_family.trim()
        : null,
      original_start: sess.start,
    });
  }

  // Load progress logs (normalize DD/MM/YYYY dates & lowercase student_id)
  const rawLogs = readJsonFile(dataDir, 'progress_logs.json');
  store.progressLogs = [];
  for (const log of rawLogs) {
    const cleanStudentId = log.student_id.trim().toUpperCase();
    if (cleanStudentId !== log.student_id) {
      findings.push({
        id: `case-log-${log.log_id}`,
        file: 'progress_logs.json',
        category: 'integrity',
        record: log.log_id,
        issue: `Non-canonical student_id "${log.student_id}" (expected "${cleanStudentId}").`,
        handling: 'Normalized to uppercase so the log is included in student progress queries.',
      });
    }
    const cleanDate = normalizeCalendarDate(log.date);
    if (!cleanDate) {
      throw new Error(`Invalid progress log date for ${log.log_id}: ${log.date}`);
    }
    if (cleanDate !== log.date) {
      findings.push({
        id: `date-log-${log.log_id}`,
        file: 'progress_logs.json',
        category: 'temporal',
        record: log.log_id,
        issue: `Non-ISO date format "${log.date}" (DD/MM/YYYY).`,
        handling: `Normalized to ISO "${cleanDate}" for range filtering, sorting, and output.`,
      });
    }
    store.progressLogs.push({
      log_id: log.log_id.trim().toUpperCase(),
      student_id: cleanStudentId,
      date: cleanDate,
      text: log.text.trim(),
      logged_by: log.logged_by.trim().toUpperCase(),
    });
  }
  store.progressLogs.sort((a, b) =>
    a.date === b.date ? a.log_id.localeCompare(b.log_id) : a.date.localeCompare(b.date)
  );

  // Detect roadmap vs progress_logs contradictions dynamically
  for (const roadmap of store.roadmaps.values()) {
    const warnings = store.getRoadmapWarnings(roadmap);
    for (const w of warnings) {
      if (w.startsWith('Conflict:')) {
        findings.push({
          id: `conflict-${roadmap.student_id}`,
          file: 'roadmaps.json + progress_logs.json',
          category: 'integrity',
          record: roadmap.student_id,
          issue: w,
          handling: 'Returned in get_roadmap warnings so the assistant surfaces the discrepancy instead of trusting stale status.',
        });
      }
    }
  }

  // Load FAQs (deduplicate duplicate questions, keeping newest updated_at)
  const rawFaqs = readJsonFile(dataDir, 'faqs.json');
  const byQuestion = new Map();
  for (const faq of rawFaqs) {
    const key = faq.question.trim().toLowerCase().replace(/\s+/g, ' ');
    const list = byQuestion.get(key) ?? [];
    list.push(faq);
    byQuestion.set(key, list);
  }

  store.faqs = [];
  store.supersededFaqIds = [];
  for (const group of byQuestion.values()) {
    group.sort((a, b) =>
      b.updated_at === a.updated_at
        ? b.faq_id.localeCompare(a.faq_id)
        : b.updated_at.localeCompare(a.updated_at)
    );
    const [latest, ...older] = group;
    store.faqs.push(latest);
    for (const stale of older) {
      store.supersededFaqIds.push(stale.faq_id);
      findings.push({
        id: `faq-stale-${stale.faq_id}`,
        file: 'faqs.json',
        category: 'policy',
        record: `${stale.faq_id} → ${latest.faq_id}`,
        issue: `Duplicate question "${latest.question}" (${stale.faq_id} updated ${stale.updated_at} superseded by ${latest.faq_id} updated ${latest.updated_at}).`,
        handling: `Excluded ${stale.faq_id} from search_faqs; enforced latest policy from ${latest.faq_id}.`,
      });
    }
  }

  for (const faq of store.faqs) {
    if (faq.audience === 'internal') {
      findings.push({
        id: `faq-internal-${faq.faq_id}`,
        file: 'faqs.json',
        category: 'privacy',
        record: faq.faq_id,
        issue: `Internal-only FAQ: "${faq.question}".`,
        handling:
          'Visible exclusively to coach role; returns empty results (no existence leak) to teen/parent.',
      });
    }
  }

  // Note multi-parent / multi-child links for clarity
  for (const s of store.students.values()) {
    if (s.parent_ids.length > 1) {
      findings.push({
        id: `multi-parent-${s.student_id}`,
        file: 'students.json + parents.json',
        category: 'privacy',
        record: s.student_id,
        issue: `${s.name} is linked to ${s.parent_ids.length} parents (${s.parent_ids.join(', ')}).`,
        handling: 'Both verified parents receive identical access to the student.',
      });
    }
  }
  for (const p of store.parents.values()) {
    if (p.student_ids.length > 1) {
      const coaches = p.student_ids
        .map((id) => store.students.get(id)?.coach_id ?? '?')
        .join(', ');
      findings.push({
        id: `multi-child-${p.parent_id}`,
        file: 'parents.json',
        category: 'privacy',
        record: p.parent_id,
        issue: `${p.name} is linked to ${p.student_ids.length} children (${p.student_ids.join(', ')}) with coaches (${coaches}).`,
        handling: 'Access covers both children; escalations route to each child’s assigned coach.',
      });
    }
  }

  store.auditFindings = findings;
}
