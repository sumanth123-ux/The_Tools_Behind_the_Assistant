/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  authenticateCaller,
  canSeeInternalFaqs,
  fail,
  getAuthorizedStudentIds,
  requireStudentAccess,
  serializeSession,
  serializeStudent,
} from './auth.js';
import {
  getIstDate,
  getIstMonth,
  isInWinterBreak,
  normalizeCalendarDate,
  parseStrictIsoDateTime,
  POLICY,
} from './store.js';

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'have', 'has', 'had', 'to', 'of', 'in', 'on',
  'at', 'by', 'for', 'with', 'about', 'into', 'from', 'and', 'or', 'but',
  'if', 'then', 'that', 'this', 'these', 'those', 'it', 'its', 'my', 'your',
  'our', 'their', 'me', 'you', 'we', 'they', 'i', 'what', 'when', 'where',
  'which', 'who', 'whom', 'whose', 'why', 'how', 'any', 'there', 'get',
  'alcovia', 'student', 'students', 'programme', 'program',
]);

function stemToken(token) {
  if (token.length > 5 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith('ies')) return token.slice(0, -3) + 'y';
  if (token.length > 4 && token.endsWith('es')) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) {
    return token.slice(0, -1);
  }
  if (token.length > 4 && token.endsWith('ed')) return token.slice(0, -2);
  return token;
}

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
    .map(stemToken);
}

function checkUnknownArgs(args, allowed) {
  const allowedSet = new Set(allowed);
  const extra = Object.keys(args).filter((k) => !allowedSet.has(k));
  if (extra.length > 0) {
    return `Unexpected argument(s): ${extra.join(', ')}.`;
  }
  return null;
}

function handleListStudents(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['name']);
  if (extraErr) return fail('invalid_request', extraErr);

  let nameFilter = null;
  if (args.name !== undefined) {
    if (typeof args.name !== 'string') {
      return fail('invalid_request', 'Argument "name" must be a string.');
    }
    const trimmed = args.name.trim().toLowerCase();
    nameFilter = trimmed || null;
  }

  const authorizedIds = getAuthorizedStudentIds(store, caller);
  const students = [...authorizedIds]
    .sort((a, b) => a.localeCompare(b))
    .map((id) => store.students.get(id))
    .filter((s) => !nameFilter || s.name.toLowerCase().includes(nameFilter))
    .map(serializeStudent);

  return { ok: true, data: { students } };
}

function handleGetRoadmap(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['student_id']);
  if (extraErr) return fail('invalid_request', extraErr);

  const access = requireStudentAccess(store, caller, args.student_id);
  if (!access.ok) return access;

  const roadmap = store.roadmaps.get(access.student.student_id);
  if (!roadmap) {
    return fail(
      'not_found',
      `No roadmap exists yet for ${access.student.student_id}.`
    );
  }

  const warnings = store.getRoadmapWarnings(roadmap);
  const data = {
    student_id: roadmap.student_id,
    updated_at: roadmap.updated_at,
    goals: roadmap.goals,
  };
  if (warnings.length > 0) {
    data.warnings = warnings;
  }

  return { ok: true, data };
}

function handleListSessions(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['student_id', 'status']);
  if (extraErr) return fail('invalid_request', extraErr);

  const access = requireStudentAccess(store, caller, args.student_id);
  if (!access.ok) return access;

  let statusFilter = null;
  if (args.status !== undefined) {
    if (args.status !== 'upcoming' && args.status !== 'past') {
      return fail(
        'invalid_request',
        'Argument "status" must be "upcoming", "past", or omitted.'
      );
    }
    statusFilter = args.status;
  }

  const sessions = [...store.sessions.values()]
    .filter((s) => s.student_id === access.student.student_id)
    .filter((s) => {
      if (!statusFilter) return true;
      if (s.status === 'cancelled') return false;
      if (statusFilter === 'upcoming') return s.startMs > store.nowMs;
      return s.startMs <= store.nowMs;
    })
    .sort((a, b) =>
      a.startMs === b.startMs
        ? a.session_id.localeCompare(b.session_id)
        : a.startMs - b.startMs
    )
    .map((s) => serializeSession(s, caller));

  return { ok: true, data: { sessions } };
}

function handleGetProgress(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['student_id', 'from', 'to']);
  if (extraErr) return fail('invalid_request', extraErr);

  const access = requireStudentAccess(store, caller, args.student_id);
  if (!access.ok) return access;

  let fromDate = null;
  if (args.from !== undefined) {
    if (typeof args.from !== 'string') {
      return fail('invalid_request', 'Argument "from" must be a YYYY-MM-DD date string.');
    }
    fromDate = normalizeCalendarDate(args.from);
    if (!fromDate || !/^\d{4}-\d{2}-\d{2}$/.test(args.from.trim())) {
      return fail('invalid_request', 'Argument "from" must be a valid YYYY-MM-DD date.');
    }
  }

  let toDate = null;
  if (args.to !== undefined) {
    if (typeof args.to !== 'string') {
      return fail('invalid_request', 'Argument "to" must be a YYYY-MM-DD date string.');
    }
    toDate = normalizeCalendarDate(args.to);
    if (!toDate || !/^\d{4}-\d{2}-\d{2}$/.test(args.to.trim())) {
      return fail('invalid_request', 'Argument "to" must be a valid YYYY-MM-DD date.');
    }
  }

  if (fromDate && toDate && fromDate > toDate) {
    return fail(
      'invalid_request',
      `Invalid date range: "from" (${fromDate}) cannot be after "to" (${toDate}).`
    );
  }

  const entries = store.progressLogs
    .filter((l) => l.student_id === access.student.student_id)
    .filter((l) => (!fromDate || l.date >= fromDate) && (!toDate || l.date <= toDate))
    .map((l) => ({
      log_id: l.log_id,
      student_id: l.student_id,
      date: l.date,
      text: l.text,
    }));

  return { ok: true, data: { entries } };
}

function handleSearchFaqs(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['query']);
  if (extraErr) return fail('invalid_request', extraErr);

  if (typeof args.query !== 'string' || !args.query.trim()) {
    return fail('invalid_request', 'Missing or invalid required argument: query.');
  }

  const rawQuery = args.query.trim().toLowerCase();
  const queryTokens = [...new Set(tokenize(rawQuery))];
  if (queryTokens.length === 0) {
    return { ok: true, data: { results: [] } };
  }

  const allowInternal = canSeeInternalFaqs(caller);
  const candidates = [];

  for (const faq of store.faqs) {
    // Strictly hide internal FAQs from teen and parent callers without leaking existence.
    if (faq.audience === 'internal' && !allowInternal) {
      continue;
    }

    const qLower = faq.question.toLowerCase();
    const qTokens = new Set(tokenize(faq.question));
    const aTokens = new Set(tokenize(faq.answer));
    const cTokens = new Set(tokenize(faq.category));

    let matchedCount = 0;
    let score = 0;

    for (const token of queryTokens) {
      if (qTokens.has(token)) {
        score += 3;
        matchedCount += 1;
      } else if (aTokens.has(token)) {
        score += 1.25;
        matchedCount += 1;
      } else if (cTokens.has(token)) {
        score += 0.75;
        matchedCount += 1;
      }
    }

    if (qLower.replace(/[?.!]/g, '').includes(rawQuery.replace(/[?.!]/g, ''))) {
      score += 6;
    } else if (rawQuery.length >= 6 && faq.answer.toLowerCase().includes(rawQuery)) {
      score += 4;
    }

    const ratio = matchedCount / queryTokens.length;
    // Refuse weak partial matches (e.g., "retention discount" matching "sibling discount").
    const passesThreshold =
      queryTokens.length === 1
        ? matchedCount === 1 && score >= 1.25
        : queryTokens.length === 2
          ? matchedCount === 2 && score >= 2.5
          : ratio >= 0.6 && score >= 3;

    if (passesThreshold) {
      candidates.push({ faq, score });
    }
  }

  candidates.sort((a, b) =>
    b.score === a.score
      ? b.faq.updated_at.localeCompare(a.faq.updated_at)
      : b.score - a.score
  );

  if (candidates.length === 0) {
    return { ok: true, data: { results: [] } };
  }

  const topScore = candidates[0].score;
  const results = candidates
    .filter((c) => c.score >= topScore * 0.6)
    .slice(0, 5)
    .map(({ faq }) => ({
      faq_id: faq.faq_id,
      question: faq.question,
      answer: faq.answer,
      updated_at: faq.updated_at,
    }));

  return { ok: true, data: { results } };
}

function handleRescheduleSession(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['session_id', 'new_datetime']);
  if (extraErr) return fail('invalid_request', extraErr);

  if (typeof args.session_id !== 'string' || !args.session_id.trim()) {
    return fail('invalid_request', 'Missing or invalid required argument: session_id.');
  }
  if (typeof args.new_datetime !== 'string' || !args.new_datetime.trim()) {
    return fail(
      'invalid_request',
      'Missing or invalid required argument: new_datetime.'
    );
  }

  const sessionId = args.session_id.trim().toUpperCase();
  const session = store.sessions.get(sessionId);
  if (!session) {
    return fail('not_found', `No session found with session_id "${sessionId}".`);
  }

  // CRITICAL: Authorize BEFORE revealing any session state or policy errors!
  const access = requireStudentAccess(store, caller, session.student_id);
  if (!access.ok) {
    return fail(
      'forbidden',
      'You do not have permission to modify this session.'
    );
  }

  if (session.status === 'cancelled') {
    return fail(
      'invalid_request',
      `Session ${session.session_id} is cancelled and cannot be rescheduled.`
    );
  }

  if (session.status === 'completed' || session.startMs <= store.nowMs) {
    return fail(
      'invalid_request',
      `Session ${session.session_id} is already in the past or completed and cannot be rescheduled.`
    );
  }

  const noticeMs = POLICY.rescheduleNoticeHours * 60 * 60 * 1000;
  if (session.startMs - store.nowMs < noticeMs) {
    return fail(
      'invalid_request',
      `Session ${session.session_id} starts in less than ${POLICY.rescheduleNoticeHours} hours (${session.start}) and cannot be rescheduled without coach escalation.`
    );
  }

  const parsedNew = parseStrictIsoDateTime(args.new_datetime);
  if (!parsedNew.ok) {
    if (parsedNew.reason === 'missing_timezone') {
      return fail(
        'needs_clarification',
        'new_datetime must include an explicit timezone offset (for example, "2026-12-28T17:30:00+05:30" for IST).'
      );
    }
    return fail(
      'invalid_request',
      'new_datetime must be a valid ISO-8601 datetime with timezone offset (e.g. "2026-12-28T17:30:00+05:30").'
    );
  }

  if (parsedNew.epochMs <= store.nowMs) {
    return fail(
      'invalid_request',
      'Cannot reschedule a session to a time in the past.'
    );
  }

  if (parsedNew.epochMs - store.nowMs < noticeMs) {
    return fail(
      'invalid_request',
      `New session time must be at least ${POLICY.rescheduleNoticeHours} hours from now (${store.nowIso}).`
    );
  }

  if (parsedNew.epochMs === session.startMs) {
    return fail(
      'invalid_request',
      `Session ${session.session_id} is already scheduled for ${session.start}.`
    );
  }

  if (isInWinterBreak(parsedNew.epochMs)) {
    return fail(
      'invalid_request',
      `No sessions run during the winter break (30 December to 3 January IST). ${getIstDate(parsedNew.epochMs)} falls within the break.`
    );
  }

  // Enforce monthly reschedule quota per student (F017: 3 reschedules/month)
  const monthKey = getIstMonth(store.nowMs);
  const usedThisMonth = store.getRescheduleCount(session.student_id, monthKey);
  if (usedThisMonth >= POLICY.maxReschedulesPerMonth) {
    return fail(
      'invalid_request',
      `Student ${session.student_id} has already reached the limit of ${POLICY.maxReschedulesPerMonth} reschedules for ${monthKey}. Please escalate to the coach.`
    );
  }

  // Check time overlaps with any other non-cancelled session for the student or mentor.
  const newStart = parsedNew.epochMs;
  const newEnd = newStart + session.duration_min * 60 * 1000;
  for (const other of store.sessions.values()) {
    if (other.session_id === session.session_id || other.status === 'cancelled') {
      continue;
    }
    const otherStart = other.startMs;
    const otherEnd = otherStart + other.duration_min * 60 * 1000;
    const overlaps = newStart < otherEnd && otherStart < newEnd;
    if (!overlaps) continue;

    if (other.student_id === session.student_id) {
      return fail(
        'invalid_request',
        `New time conflicts with another session for ${session.student_id} (${other.session_id} at ${other.start}).`
      );
    }
    if (other.mentor_id === session.mentor_id) {
      return fail(
        'invalid_request',
        `Mentor ${session.mentor_name} is not available at ${parsedNew.istIso} due to an existing booking.`
      );
    }
  }

  const previousStart = session.start;
  session.start = parsedNew.istIso;
  session.startMs = parsedNew.epochMs;
  store.incrementRescheduleCount(session.student_id, monthKey);

  store.appendAction({
    action: 'reschedule_session',
    caller_id: caller.caller_id,
    role: caller.role,
    student_id: session.student_id,
    details: {
      session_id: session.session_id,
      previous_start: previousStart,
      new_start: session.start,
    },
  });

  return { ok: true, data: { session: serializeSession(session, caller) } };
}

function handleEscalateToCoach(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['student_id', 'reason', 'summary']);
  if (extraErr) return fail('invalid_request', extraErr);

  const access = requireStudentAccess(store, caller, args.student_id);
  if (!access.ok) return access;

  if (typeof args.reason !== 'string' || !args.reason.trim()) {
    return fail('invalid_request', 'Missing or invalid required argument: reason.');
  }
  if (typeof args.summary !== 'string' || !args.summary.trim()) {
    return fail('invalid_request', 'Missing or invalid required argument: summary.');
  }

  const reason = args.reason.trim();
  const summary = args.summary.trim();
  if (reason.length > 100) {
    return fail('invalid_request', 'Argument "reason" must be 100 characters or fewer.');
  }
  if (summary.length > 2000) {
    return fail('invalid_request', 'Argument "summary" must be 2000 characters or fewer.');
  }

  const taskId = store.allocateTaskId();
  const coachId = access.student.coach_id;

  store.appendAction({
    action: 'escalate_to_coach',
    caller_id: caller.caller_id,
    role: caller.role,
    student_id: access.student.student_id,
    details: {
      task_id: taskId,
      coach_id: coachId,
      reason,
      summary,
    },
  });

  return {
    ok: true,
    data: {
      task: {
        task_id: taskId,
        student_id: access.student.student_id,
        coach_id: coachId,
        reason,
      },
    },
  };
}

function handleLogFeedback(store, caller, args) {
  const extraErr = checkUnknownArgs(args, ['student_id', 'text']);
  if (extraErr) return fail('invalid_request', extraErr);

  const access = requireStudentAccess(store, caller, args.student_id);
  if (!access.ok) return access;

  if (typeof args.text !== 'string' || !args.text.trim()) {
    return fail('invalid_request', 'Missing or invalid required argument: text.');
  }

  const text = args.text.trim();
  if (text.length > 2000) {
    return fail('invalid_request', 'Argument "text" must be 2000 characters or fewer.');
  }

  const feedbackId = store.allocateFeedbackId();

  store.appendAction({
    action: 'log_feedback',
    caller_id: caller.caller_id,
    role: caller.role,
    student_id: access.student.student_id,
    details: {
      feedback_id: feedbackId,
      text,
    },
  });

  return {
    ok: true,
    data: {
      feedback: {
        feedback_id: feedbackId,
        student_id: access.student.student_id,
      },
    },
  };
}

export const TOOL_NAMES = [
  'list_students',
  'get_roadmap',
  'list_sessions',
  'get_progress',
  'search_faqs',
  'reschedule_session',
  'escalate_to_coach',
  'log_feedback',
];

function toHttpStatus(res) {
  if (res.ok) return 200;
  switch (res.error.code) {
    case 'forbidden':
      return 403;
    case 'not_found':
      return 404;
    case 'needs_clarification':
      return 409;
    case 'invalid_request':
    default:
      return 400;
  }
}

export function executeTool(store, toolName, body) {
  if (!TOOL_NAMES.includes(toolName)) {
    const res = fail('not_found', `Unknown tool "${toolName}". Call GET /tools to list available tools.`);
    return { status: toHttpStatus(res), response: res };
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    const res = fail('invalid_request', 'Request body must be a JSON object.');
    return { status: 400, response: res };
  }

  const auth = authenticateCaller(store, body.caller_id, body.role);
  if (!auth.ok) {
    return { status: toHttpStatus(auth), response: auth };
  }

  const rawArgs = body.args === undefined ? {} : body.args;
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    const res = fail('invalid_request', 'Field "args" must be a JSON object.');
    return { status: 400, response: res };
  }

  let result;
  switch (toolName) {
    case 'list_students':
      result = handleListStudents(store, auth.caller, rawArgs);
      break;
    case 'get_roadmap':
      result = handleGetRoadmap(store, auth.caller, rawArgs);
      break;
    case 'list_sessions':
      result = handleListSessions(store, auth.caller, rawArgs);
      break;
    case 'get_progress':
      result = handleGetProgress(store, auth.caller, rawArgs);
      break;
    case 'search_faqs':
      result = handleSearchFaqs(store, auth.caller, rawArgs);
      break;
    case 'reschedule_session':
      result = handleRescheduleSession(store, auth.caller, rawArgs);
      break;
    case 'escalate_to_coach':
      result = handleEscalateToCoach(store, auth.caller, rawArgs);
      break;
    case 'log_feedback':
      result = handleLogFeedback(store, auth.caller, rawArgs);
      break;
    default:
      result = fail('not_found', `Unknown tool "${toolName}".`);
  }

  return { status: toHttpStatus(result), response: result };
}
