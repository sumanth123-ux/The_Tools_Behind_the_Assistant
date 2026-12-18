/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createDataStore, DEFAULT_DATA_DIR, POLICY } from './src/server/store.js';
import { runAllToolTests } from './src/server/testRunner.js';
import { TOOL_DEFINITIONS } from './src/server/toolDefs.js';
import { executeTool } from './src/server/tools.js';

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const store = createDataStore();

  app.use(express.json({ limit: '64kb' }));

  // Handle malformed JSON request bodies cleanly in the assignment format.
  app.use((err, _req, res, next) => {
    if (err?.type === 'entity.parse.failed' || err?.status === 400) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'invalid_request',
          message: 'Request body must be valid JSON.',
        },
      });
      return;
    }
    next(err);
  });

  // --- Assignment HTTP contract ---

  app.get('/tools', (_req, res) => {
    res.json({ tools: TOOL_DEFINITIONS });
  });

  app.post('/tools/:tool_name', (req, res) => {
    const { status, response } = executeTool(store, req.params.tool_name, req.body);
    res.status(status).json(response);
  });

  app.post('/reset', (_req, res) => {
    store.reset();
    res.json({
      ok: true,
      data: {
        reset: true,
        now: store.nowIso,
        actions_cleared: true,
      },
    });
  });

  // --- Workbench helper endpoints (for the interactive React UI) ---

  app.get('/api/meta', (_req, res) => {
    res.json({
      now: store.nowIso,
      timezone: store.meta.timezone,
      policy: POLICY,
      counts: {
        students: store.students.size,
        parents: store.parents.size,
        coaches: store.coaches.size,
        roadmaps: store.roadmaps.size,
        sessions: store.sessions.size,
        progress_logs: store.progressLogs.length,
        faqs_active: store.faqs.length,
        faqs_superseded: store.supersededFaqIds.length,
        actions_logged: store.actionsLog.length,
        audit_findings: store.auditFindings.length,
      },
      callers: {
        teen: [...store.students.values()].map((s) => ({
          id: s.student_id,
          label: `${s.student_id} — ${s.name}${s.status === 'paused' ? ' (paused)' : ''}`,
        })),
        parent: [...store.parents.values()].map((p) => ({
          id: p.parent_id,
          label: `${p.parent_id} — ${p.name} (${p.student_ids.join(', ')})`,
        })),
        coach: [...store.coaches.values()].map((c) => ({
          id: c.coach_id,
          label: `${c.coach_id} — ${c.name} (${c.student_ids.length} students)`,
        })),
      },
    });
  });

  app.get('/api/actions', (_req, res) => {
    res.json({ actions: store.actionsLog });
  });

  app.get('/api/data-audit', (_req, res) => {
    res.json({
      findings: store.auditFindings,
      superseded_faq_ids: store.supersededFaqIds,
    });
  });

  app.get('/api/samples', (_req, res) => {
    const samplePath = path.resolve(DEFAULT_DATA_DIR, 'sample_calls.json');
    const samples = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
    res.json({ samples });
  });

  app.post('/api/run-tests', (_req, res) => {
    const report = runAllToolTests(DEFAULT_DATA_DIR);
    res.json(report);
  });

  // --- Frontend serving (Vite dev middleware in dev, dist/ in prod) ---
  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Alcovia tool service listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
