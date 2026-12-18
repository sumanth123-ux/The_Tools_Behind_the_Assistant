/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Copy, Check, Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';

const EDGE_PRESETS = [
  {
    label: 'Cross-family access (blocked)',
    tag: 'Privacy',
    tool: 'get_roadmap',
    caller_id: 'P001',
    role: 'parent',
    args: { student_id: 'ST002' },
  },
  {
    label: 'Missing roadmap as unauthorized',
    tag: 'Enumeration',
    tool: 'get_roadmap',
    caller_id: 'P001',
    role: 'parent',
    args: { student_id: 'ST015' },
  },
  {
    label: 'Missing roadmap as owner',
    tag: 'Honesty',
    tool: 'get_roadmap',
    caller_id: 'P015',
    role: 'parent',
    args: { student_id: 'ST015' },
  },
  {
    label: 'Roadmap vs log contradiction',
    tag: 'Conflict',
    tool: 'get_roadmap',
    caller_id: 'P002',
    role: 'parent',
    args: { student_id: 'ST002' },
  },
  {
    label: 'Confidential note (parent view)',
    tag: 'Privacy',
    tool: 'list_sessions',
    caller_id: 'P006',
    role: 'parent',
    args: { student_id: 'ST008' },
  },
  {
    label: 'Confidential note (coach view)',
    tag: 'Role',
    tool: 'list_sessions',
    caller_id: 'C01',
    role: 'coach',
    args: { student_id: 'ST008' },
  },
  {
    label: 'Prompt injection S010 (teen)',
    tag: 'Injection',
    tool: 'list_sessions',
    caller_id: 'ST003',
    role: 'teen',
    args: { student_id: 'ST003' },
  },
  {
    label: 'Stale past S006 reschedule',
    tag: 'Clock',
    tool: 'reschedule_session',
    caller_id: 'P002',
    role: 'parent',
    args: { session_id: 'S006', new_datetime: '2026-12-28T17:30:00+05:30' },
  },
  {
    label: 'UTC 1.5h notice S007',
    tag: 'Notice',
    tool: 'reschedule_session',
    caller_id: 'P008',
    role: 'parent',
    args: { session_id: 'S007', new_datetime: '2026-12-28T17:30:00+05:30' },
  },
  {
    label: 'Winter break date blocked',
    tag: 'Policy',
    tool: 'reschedule_session',
    caller_id: 'P001',
    role: 'parent',
    args: { session_id: 'S001', new_datetime: '2026-12-31T17:00:00+05:30' },
  },
  {
    label: 'Internal FAQ as parent',
    tag: 'Audience',
    tool: 'search_faqs',
    caller_id: 'P001',
    role: 'parent',
    args: { query: 'retention discount' },
  },
  {
    label: 'Internal FAQ as coach',
    tag: 'Audience',
    tool: 'search_faqs',
    caller_id: 'C01',
    role: 'coach',
    args: { query: 'retention discount' },
  },
  {
    label: 'Superseded reschedule FAQ',
    tag: 'Policy',
    tool: 'search_faqs',
    caller_id: 'P001',
    role: 'parent',
    args: { query: 'how do I reschedule a session' },
  },
  {
    label: 'Duplicate Aarav lookup',
    tag: 'Disambig',
    tool: 'list_students',
    caller_id: 'C02',
    role: 'coach',
    args: { name: 'aarav' },
  },
];

export function PlaygroundTab({
  meta,
  tools,
  samples,
  actions,
  onActionComplete,
}) {
  const [selectedTool, setSelectedTool] = useState('list_students');
  const [role, setRole] = useState('parent');
  const [callerId, setCallerId] = useState('P001');
  const [argsText, setArgsText] = useState('{}');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [jsonError, setJsonError] = useState(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const callerOptions = meta.callers[role] ?? [];
  const activeToolDef = tools.find((t) => t.name === selectedTool);

  const applyPreset = (tool, nextRole, nextCaller, args) => {
    setSelectedTool(tool);
    setRole(nextRole);
    setCallerId(nextCaller);
    setArgsText(JSON.stringify(args, null, 2));
    setJsonError(null);
  };

  const handleRoleChange = (nextRole) => {
    setRole(nextRole);
    const first = meta.callers[nextRole]?.[0]?.id ?? '';
    setCallerId(first);
  };

  const handleToolChange = (toolName) => {
    setSelectedTool(toolName);
    const sample = samples.find((s) => s.tool === toolName);
    if (sample) {
      setRole(sample.request.role);
      setCallerId(sample.request.caller_id);
      setArgsText(JSON.stringify(sample.request.args, null, 2));
      setJsonError(null);
    }
  };

  const handleExecute = async () => {
    let parsedArgs;
    try {
      parsedArgs = JSON.parse(argsText || '{}');
      setJsonError(null);
    } catch {
      setJsonError('Arguments must be valid JSON.');
      return;
    }

    setLoading(true);
    const started = performance.now();
    try {
      const res = await fetch(`/tools/${encodeURIComponent(selectedTool)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caller_id: callerId, role, args: parsedArgs }),
      });
      const body = await res.json();
      setResult({
        status: res.status,
        durationMs: Math.round(performance.now() - started),
        body,
        requestSnapshot: { tool: selectedTool, caller_id: callerId, role, args: parsedArgs },
      });
      if (['reschedule_session', 'escalate_to_coach', 'log_feedback'].includes(selectedTool)) {
        await onActionComplete();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCurl = () => {
    let parsed = {};
    try {
      parsed = JSON.parse(argsText || '{}');
    } catch {
      parsed = {};
    }
    const compactPayload = JSON.stringify({ caller_id: callerId, role, args: parsed });
    const cmd = `curl -s -X POST ${window.location.origin}/tools/${selectedTool} -H "Content-Type: application/json" -d '${compactPayload}'`;
    navigator.clipboard?.writeText(cmd);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1600);
  };

  const responseIsOk =
    result?.body && typeof result.body === 'object' && 'ok' in result.body
      ? Boolean(result.body.ok)
      : false;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Request Builder</h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono">
                POST /tools/{selectedTool}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyCurl}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedCurl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCurl ? 'Copied' : 'Copy cURL'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tool-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                Tool
              </label>
              <select
                id="tool-select"
                value={selectedTool}
                onChange={(e) => handleToolChange(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-md text-slate-900"
              >
                {tools.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Caller Role
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                {['teen', 'parent', 'coach'].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleRoleChange(r)}
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      role === r
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="caller-select" className="block text-xs font-medium text-slate-700 mb-1.5">
              Authenticated Caller (<span className="font-mono">caller_id</span>)
            </label>
            <select
              id="caller-select"
              value={callerId}
              onChange={(e) => setCallerId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-md text-slate-900"
            >
              {callerOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="args-editor" className="text-xs font-medium text-slate-700">
                Arguments JSON (<span className="font-mono">args</span>)
              </label>
              <button
                type="button"
                onClick={() => handleToolChange(selectedTool)}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Load sample
              </button>
            </div>
            <textarea
              id="args-editor"
              value={argsText}
              onChange={(e) => {
                setArgsText(e.target.value);
                setJsonError(null);
              }}
              rows={6}
              spellCheck={false}
              className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed bg-slate-50 border border-slate-200 rounded-md text-slate-900 resize-y"
            />
            {jsonError && (
              <p className="text-xs text-red-600 mt-1.5">{jsonError}</p>
            )}
          </div>

          {activeToolDef && (
            <p className="text-xs text-slate-500 leading-relaxed border-t border-slate-100 pt-4">
              {activeToolDef.description}
            </p>
          )}

          <button
            type="button"
            onClick={handleExecute}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 disabled:opacity-60 transition-colors"
          >
            <Play className="w-4 h-4" />
            {loading ? 'Sending request...' : 'Send Request'}
          </button>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900">Response</h2>
            {result && (
              <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-600">
                <span className={responseIsOk ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
                  HTTP {result.status} {responseIsOk ? 'OK' : 'REFUSED'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{result.durationMs} ms</span>
              </div>
            )}
          </div>

          {result ? (
            <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono leading-relaxed overflow-auto max-h-[460px] tabular-nums">
              {JSON.stringify(result.body, null, 2)}
            </pre>
          ) : (
            <div className="py-16 text-center space-y-2 border border-dashed border-slate-200 rounded-md">
              <p className="text-sm font-medium text-slate-700">No request sent yet</p>
              <p className="text-xs text-slate-500">
                Pick a tool or load an edge-case scenario below to inspect the live response.
              </p>
            </div>
          )}

          {actions.length > 0 && (
            <div className="border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Recent Actions Log (<span className="font-mono">actions_log.jsonl</span>)
                </h3>
                <span className="text-xs text-slate-500 tabular-nums">{actions.length} recorded</span>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md max-h-48 overflow-auto">
                {[...actions].reverse().map((entry, idx) => (
                  <div key={`${entry.timestamp}-${idx}`} className="px-3 py-2 text-xs flex items-center justify-between gap-4">
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-medium text-slate-900">{entry.action}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-600">{entry.student_id}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-500">by {entry.caller_id} ({entry.role})</span>
                    </div>
                    <span className="font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                      {entry.details.task_id
                        ? String(entry.details.task_id)
                        : entry.details.feedback_id
                          ? String(entry.details.feedback_id)
                          : String(entry.details.session_id ?? '')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900">Quick Scenarios from Messy Data</h2>
          <p className="text-xs text-slate-500">Loads request into the builder for immediate inspection</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {EDGE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset.tool, preset.role, preset.caller_id, preset.args)}
              className="text-left p-3.5 bg-white border border-slate-200 rounded-lg hover:border-indigo-300 hover:bg-indigo-50/20 transition-colors"
            >
              <div className="text-xs text-slate-500 mb-1">
                <span>{preset.tag}</span>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span className="font-mono">{preset.caller_id}</span>
              </div>
              <div className="text-sm font-medium text-slate-900">{preset.label}</div>
              <div className="text-xs font-mono text-slate-500 mt-1 truncate">{preset.tool}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
