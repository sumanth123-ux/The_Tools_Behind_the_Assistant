/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, Play, XCircle } from 'lucide-react';
import { useState } from 'react';

export function TestsTab({ report, running, onRun }) {
  const [categoryFilter, setCategoryFilter] = useState('All');

  const categories = report
    ? ['All', ...new Set(report.results.map((r) => r.category))]
    : ['All'];

  const filtered = report
    ? report.results.filter(
        (r) => categoryFilter === 'All' || r.category === categoryFilter
      )
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Automated Test Suite</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {report
              ? `${report.passed} of ${report.total} passed · ${report.failed} failed · ${report.duration_ms} ms · Isolated in-memory store`
              : 'Runs the same suite as npm test without modifying active state.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRun}
          disabled={running}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running suite...' : 'Run All Tests'}
        </button>
      </div>

      {report ? (
        <>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4 font-medium w-24">Result</th>
                  <th className="py-2.5 px-4 font-medium w-44">Category</th>
                  <th className="py-2.5 px-4 font-medium">Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          item.passed ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {item.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        {item.passed ? 'Pass' : 'Fail'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {item.category}
                    </td>
                    <td className="py-2.5 px-4 text-slate-900">
                      <div>{item.name}</div>
                      {item.error && (
                        <div className="font-mono text-red-700 mt-1 break-all">
                          {item.error}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg py-16 text-center space-y-3">
          <p className="text-sm font-medium text-slate-800">Ready to run checks</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Verifies all 8 sample contracts, cross-family privacy refusals, role spoofing, prompt injection containment, timezone normalization, stale FAQ removal, and action limits.
          </p>
          <button
            type="button"
            onClick={onRun}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-indigo-600 rounded-md hover:bg-indigo-700 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            Run All Tests
          </button>
        </div>
      )}
    </div>
  );
}
