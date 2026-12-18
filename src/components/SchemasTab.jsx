/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export function SchemasTab({ tools }) {
  const [copied, setCopied] = useState(false);

  const handleCopyAll = () => {
    navigator.clipboard?.writeText(JSON.stringify({ tools }, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Tool Definitions</h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            GET /tools · {tools.length} registered tools
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopyAll}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied JSON' : 'Copy GET /tools JSON'}
        </button>
      </div>

      <div className="space-y-4">
        {tools.map((tool) => {
          const props = Object.entries(tool.parameters.properties ?? {});
          const requiredSet = new Set(tool.parameters.required ?? []);
          return (
            <article key={tool.name} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold font-mono text-slate-900">{tool.name}</h3>
                <span className="text-xs text-slate-500 font-mono">
                  POST /tools/{tool.name}
                </span>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed max-w-4xl">
                {tool.description}
              </p>

              {props.length > 0 ? (
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 font-medium">Argument</th>
                        <th className="py-2.5 px-3 font-medium">Type</th>
                        <th className="py-2.5 px-3 font-medium">Requirement</th>
                        <th className="py-2.5 px-3 font-medium">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {props.map(([name, schema]) => (
                        <tr key={name}>
                          <td className="py-2.5 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {name}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {schema.enum ? schema.enum.join(' | ') : schema.type ?? 'any'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                            {requiredSet.has(name) ? 'Required' : 'Optional'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 leading-relaxed">
                            {schema.description}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-slate-500">No arguments required.</p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
