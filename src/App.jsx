/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AuditTab } from './components/AuditTab.jsx';
import { PlaygroundTab } from './components/PlaygroundTab.jsx';
import { SchemasTab } from './components/SchemasTab.jsx';
import { TestsTab } from './components/TestsTab.jsx';

export default function App() {
  const [activeTab, setActiveTab] = useState('playground');
  const [meta, setMeta] = useState(null);
  const [tools, setTools] = useState([]);
  const [samples, setSamples] = useState([]);
  const [actions, setActions] = useState([]);
  const [findings, setFindings] = useState([]);
  const [testReport, setTestReport] = useState(null);
  const [runningTests, setRunningTests] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetNotice, setResetNotice] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const refreshLiveState = useCallback(async () => {
    const [metaRes, actionsRes] = await Promise.all([
      fetch('/api/meta'),
      fetch('/api/actions'),
    ]);
    if (!metaRes.ok || !actionsRes.ok) {
      throw new Error('Failed to load service state.');
    }
    setMeta(await metaRes.json());
    const actData = await actionsRes.json();
    setActions(actData.actions);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [metaRes, toolsRes, samplesRes, actionsRes, auditRes] = await Promise.all([
          fetch('/api/meta'),
          fetch('/tools'),
          fetch('/api/samples'),
          fetch('/api/actions'),
          fetch('/api/data-audit'),
        ]);
        if (!metaRes.ok || !toolsRes.ok || !samplesRes.ok || !actionsRes.ok || !auditRes.ok) {
          throw new Error('Could not reach the tool service API.');
        }
        const [metaJson, toolsJson, samplesJson, actionsJson, auditJson] = await Promise.all([
          metaRes.json(),
          toolsRes.json(),
          samplesRes.json(),
          actionsRes.json(),
          auditRes.json(),
        ]);
        if (!active) return;
        setMeta(metaJson);
        setTools(toolsJson.tools);
        setSamples(samplesJson.samples);
        setActions(actionsJson.actions);
        setFindings(auditJson.findings);
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to initialize workbench.');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleReset = async () => {
    setResetting(true);
    setResetNotice(null);
    try {
      const res = await fetch('/reset', { method: 'POST' });
      if (!res.ok) throw new Error('Reset failed.');
      await refreshLiveState();
      setResetNotice('Dataset restored and actions_log.jsonl cleared.');
      setTimeout(() => setResetNotice(null), 2800);
    } finally {
      setResetting(false);
    }
  };

  const handleRunTests = async () => {
    setRunningTests(true);
    try {
      const res = await fetch('/api/run-tests', { method: 'POST' });
      if (!res.ok) throw new Error('Failed to run tests.');
      setTestReport(await res.json());
    } finally {
      setRunningTests(false);
    }
  };

  const navItems = [
    { id: 'playground', label: 'Playground' },
    { id: 'schemas', label: 'Tool Schemas' },
    { id: 'tests', label: 'Test Suite' },
    { id: 'audit', label: 'Data Audit' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('playground');
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Alcovia Tool Layer
          </a>

          <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`text-sm font-medium py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'border-indigo-600 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resetting ? 'Resetting...' : 'Reset State'}
          </button>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-6 py-8 space-y-6">
        {loadError && (
          <div className="p-4 bg-white border border-red-200 rounded-lg text-sm text-red-700">
            {loadError}
          </div>
        )}

        {resetNotice && (
          <div className="px-4 py-2.5 bg-white border border-slate-200 rounded-md text-xs text-slate-700">
            {resetNotice}
          </div>
        )}

        {meta && (
          <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Assistant Tool Service
              </h1>
              <p className="text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Clock: {meta.now}</span>
                <span aria-hidden="true">·</span>
                <span>{meta.timezone}</span>
                <span aria-hidden="true">·</span>
                <span>{meta.counts.students} students</span>
                <span aria-hidden="true">·</span>
                <span>{meta.counts.sessions} sessions (deduped)</span>
                <span aria-hidden="true">·</span>
                <span>{meta.counts.faqs_active} active FAQs ({meta.counts.faqs_superseded} superseded)</span>
                <span aria-hidden="true">·</span>
                <span>{meta.counts.actions_logged} actions logged</span>
              </p>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              Notice ≥ {meta.policy.rescheduleNoticeHours}h · Limit {meta.policy.maxReschedulesPerMonth}/mo · Winter break Dec 30–Jan 3
            </p>
          </div>
        )}

        {!meta && !loadError && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="h-96 bg-white border border-slate-200 rounded-lg animate-pulse" />
            <div className="h-96 bg-white border border-slate-200 rounded-lg animate-pulse" />
          </div>
        )}

        {meta && activeTab === 'playground' && (
          <PlaygroundTab
            meta={meta}
            tools={tools}
            samples={samples}
            actions={actions}
            onActionComplete={refreshLiveState}
          />
        )}

        {meta && activeTab === 'schemas' && <SchemasTab tools={tools} />}

        {meta && activeTab === 'tests' && (
          <TestsTab report={testReport} running={runningTests} onRun={handleRunTests} />
        )}

        {meta && activeTab === 'audit' && (
          <AuditTab findings={findings} actions={actions} />
        )}
      </main>
    </div>
  );
}
