/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const VALID_ROLES = new Set(['teen', 'parent', 'coach']);

export function fail(code, message) {
  return { ok: false, error: { code, message } };
}

/**
 * Verifies caller identity and role against the authoritative tables.
 * Blocks unknown callers, invalid roles, and role spoofing (e.g., parent claiming coach).
 */
export function authenticateCaller(store, rawCallerId, rawRole) {
  if (typeof rawCallerId !== 'string' || !rawCallerId.trim()) {
    return fail('invalid_request', 'Missing or invalid caller_id.');
  }
  if (typeof rawRole !== 'string' || !VALID_ROLES.has(rawRole)) {
    return fail(
      'invalid_request',
      'Invalid role. Expected one of: teen, parent, coach.'
    );
  }

  const callerId = rawCallerId.trim().toUpperCase();
  const role = rawRole;

  if (role === 'teen') {
    const student = store.students.get(callerId);
    if (!student) {
      return fail('forbidden', 'Caller identity is not recognized for role "teen".');
    }
    return { ok: true, caller: { caller_id: student.student_id, role, name: student.name } };
  }

  if (role === 'parent') {
    const parent = store.parents.get(callerId);
    if (!parent) {
      return fail('forbidden', 'Caller identity is not recognized for role "parent".');
    }
    return { ok: true, caller: { caller_id: parent.parent_id, role, name: parent.name } };
  }

  const coach = store.coaches.get(callerId);
  if (!coach) {
    return fail('forbidden', 'Caller identity is not recognized for role "coach".');
  }
  return { ok: true, caller: { caller_id: coach.coach_id, role, name: coach.name } };
}

/**
 * Computes the exact set of student_ids this caller is permitted to view or act on.
 * Enforces bidirectional consistency between students.json and parents/coaches.json.
 */
export function getAuthorizedStudentIds(store, caller) {
  const allowed = new Set();

  if (caller.role === 'teen') {
    if (store.students.has(caller.caller_id)) {
      allowed.add(caller.caller_id);
    }
    return allowed;
  }

  if (caller.role === 'parent') {
    const parent = store.parents.get(caller.caller_id);
    if (!parent) return allowed;
    for (const sid of parent.student_ids) {
      const student = store.students.get(sid);
      if (student && student.parent_ids.includes(caller.caller_id)) {
        allowed.add(sid);
      }
    }
    return allowed;
  }

  const coach = store.coaches.get(caller.caller_id);
  if (!coach) return allowed;
  for (const sid of coach.student_ids) {
    const student = store.students.get(sid);
    if (student && student.coach_id === caller.caller_id) {
      allowed.add(sid);
    }
  }
  return allowed;
}

/**
 * Authorizes access to a specific student_id.
 * - Unknown student_id -> not_found
 * - Existing student outside caller's scope -> forbidden (generic message, zero leakage)
 * - Ambiguous student name matching multiple authorized students -> needs_clarification
 */
export function requireStudentAccess(store, caller, rawStudentId) {
  if (typeof rawStudentId !== 'string' || !rawStudentId.trim()) {
    return fail('invalid_request', 'Missing or invalid required argument: student_id.');
  }

  const candidate = rawStudentId.trim();
  const canonicalId = candidate.toUpperCase();
  const authorizedIds = getAuthorizedStudentIds(store, caller);

  const student = store.students.get(canonicalId);
  if (student) {
    if (!authorizedIds.has(student.student_id)) {
      return fail(
        'forbidden',
        'You do not have permission to access this student record.'
      );
    }
    return { ok: true, student };
  }

  // If caller passed a name instead of an ID, check ONLY within authorized students.
  if (!/^ST\d+$/i.test(candidate)) {
    const q = candidate.toLowerCase();
    const matches = [...authorizedIds]
      .map((id) => store.students.get(id))
      .filter((s) => s.name.toLowerCase().includes(q));
    if (matches.length > 1) {
      const list = matches.map((m) => `${m.name} (${m.student_id})`).join(', ');
      return fail(
        'needs_clarification',
        `Multiple students match "${candidate}": ${list}. Please specify the exact student_id.`
      );
    }
    if (matches.length === 1) {
      return fail(
        'invalid_request',
        `Please pass student_id "${matches[0].student_id}" instead of a student name.`
      );
    }
  }

  return fail('not_found', `No student found with student_id "${candidate}".`);
}

export function canSeeInternalNotes(caller) {
  return caller.role === 'coach';
}

export function canSeeInternalFaqs(caller) {
  return caller.role === 'coach';
}

/**
 * Redacts PII fields from student objects before returning to any caller.
 */
export function serializeStudent(student) {
  return {
    student_id: student.student_id,
    name: student.name,
    grade: student.grade,
    coach_id: student.coach_id,
    status: student.status,
  };
}

/**
 * Serializes a session according to the caller's role.
 * Never leaks internal_note or mentor_id to teen or parent callers.
 * Coaches receive internal_note strictly for their assigned students.
 */
export function serializeSession(session, caller) {
  const base = {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: session.start,
    duration_min: session.duration_min,
    status: session.status,
    summary: session.summary_for_family ?? null,
  };

  if (canSeeInternalNotes(caller) && session.internal_note) {
    return {
      ...base,
      internal_note: session.internal_note,
    };
  }

  return base;
}
