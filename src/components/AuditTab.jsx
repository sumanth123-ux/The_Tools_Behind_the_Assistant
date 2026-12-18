/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';

const CATEGORIES = [
  { id: 'all', label: 'All Findings' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'security', label: 'Security' },
  { id: 'temporal', label: 'Time & Status' },
  { id: 'integrity', label: 'Data Integrity' },
  { id: 'policy', label: 'Policy' },
];

export function AuditTab({ findings, actions }) {
  const [filter, setFilter] = useState('all');

  const visible = findings.filter((f) => filter === 'all' || f.category === filter);

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Dataset Audit</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {findings.length} anomalies and sensitive patterns detected automatically when loading <span className="font-mono">data/*.json</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilter(cat.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                filter === cat.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-medium w-24">Category</th>
                <th className="py-2.5 px-4 font-medium w-36">Record</th>
                <th className="py-2.5 px-4 font-medium w-44">Source</th>
                <th className="py-2.5 px-4 font-medium">What Was Found</th>
                <th className="py-2.5 px-4 font-medium">How the Tool Layer Handles It</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((f) => (
                <tr key={f.id} className="align-top hover:bg-slate-50/70">
                  <td className="py-3 px-4 capitalize text-slate-600 whitespace-nowrap">
                    {f.category}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-900 whitespace-nowrap">
                    {f.record}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                    {f.file}
                  </td>
                  <td className="py-3 px-4 text-slate-700 leading-relaxed max-w-sm">
                    {f.issue}
                  </td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed max-w-sm">
                    {f.handling}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">Action Log (<span className="font-mono text-sm">actions_log.jsonl</span>)</h2>
          <span className="text-xs text-slate-500 tabular-nums">{actions.length} entries</span>
        </div>

        {actions.length > 0 ? (
          <pre className="p-4 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono leading-relaxed overflow-auto max-h-80">
            {actions.map((a) => JSON.stringify(a)).join('\n')}
          </pre>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg py-10 text-center">
            <p className="text-xs text-slate-500">
              No actions recorded since the last reset. Use the Playground to call <span className="font-mono">reschedule_session</span>, <span className="font-mono">escalate_to_coach</span>, or <span className="font-mono">log_feedback</span>.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
