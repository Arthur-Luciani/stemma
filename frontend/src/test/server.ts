import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

import type { PracticePlanRequest } from '../api/types';
import {
  makeCloudRestore,
  makeCloudStatus,
  makeDefaultPresets,
  makeDiskUsage,
  makeHealth,
  ATTEMPT_EXAMPLES,
  makeAttempt,
  makeRudiments,
  makeSummary,
  makeSystemUpdate,
  makeYtDlpStatus,
  sessionList,
} from './fixtures';
import { makeCalibrationPlan, makePlan, rudimentByNumber } from './practicePlan';

/** Respostas padrão "vazias"; cada teste sobrescreve com `server.use(...)`. */
export const CALIBRATION_ID = '7a5f3c1e-0000-4000-8000-000000000334';

export const server = setupServer(
  http.get('*/api/jobs', () => HttpResponse.json({ items: [] })),
  http.get('*/api/sessions', () => HttpResponse.json(sessionList([]))),
  http.get('*/api/presets', () => HttpResponse.json({ items: makeDefaultPresets() })),
  http.get('*/api/sessions/:id/sections', () => HttpResponse.json({ items: [] })),
  http.get('*/api/artists', () => HttpResponse.json([])),
  http.get('*/api/setlists', () => HttpResponse.json({ items: [], library_total: 0 })),
  http.get('*/api/system/update', () => HttpResponse.json(makeSystemUpdate())),
  http.get('*/api/system/disk', () => HttpResponse.json(makeDiskUsage())),
  http.get('*/api/system/ytdlp', () => HttpResponse.json(makeYtDlpStatus())),
  http.get('*/health', () => HttpResponse.json(makeHealth())),
  http.get('*/api/practice/rudiments', () => HttpResponse.json({ items: makeRudiments() })),
  // Nenhuma tentativa guardada: o histórico e o Seu treino vazios (#297).
  http.get('*/api/practice/attempts', () => HttpResponse.json({ items: [], history: null })),
  http.get('*/api/practice/summary', () => HttpResponse.json(makeSummary())),
  // A sequência da tentativa (#327).
  http.post('*/api/practice/plans', async ({ request }) => {
    const { rudiment, bpm, bars, output } = (await request.json()) as PracticePlanRequest;
    const plan = makePlan(rudimentByNumber(rudiment), bpm, bars, { drum: output === 'drum_midi' });
    return HttpResponse.json(plan, { status: 201 });
  }),
  // A rodada da calibração (#330) e a conta do PC: 42 ms de atraso.
  http.get('*/api/practice/calibrations/plan', ({ request }) =>
    HttpResponse.json(
      makeCalibrationPlan({ drum: new URL(request.url).searchParams.has('profile') }),
    ),
  ),
  http.post('*/api/practice/calibrations', () =>
    HttpResponse.json({ id: CALIBRATION_ID, constant_ms: -42, spread_ms: 5.5 }, { status: 201 }),
  ),
  // Uma TD-07 já com o kit da Prática: nada a preparar (#332).
  http.post('*/api/practice/drums/setup', () =>
    HttpResponse.json({
      profile: 'td07',
      send: [],
      await_replies: 0,
      timeout_ms: 0,
      wait_ms: 0,
      restore: [],
      done: true,
    }),
  ),
  // As tentativas de exemplo (#296), pelo id.
  http.get('*/api/practice/attempts/:id', ({ params }) => {
    const found = ATTEMPT_EXAMPLES.map((k) => makeAttempt(k)).find((a) => a.id === params.id);
    return found
      ? HttpResponse.json(found)
      : HttpResponse.json(
          { error: { code: 'practice_attempt_not_found', message: 'Tentativa não encontrada.' } },
          { status: 404 },
        );
  }),
  http.get('*/api/cloud', () => HttpResponse.json(makeCloudStatus())),
  // Restaurar da nuvem (#176): sem oferta por padrão.
  http.get('*/api/cloud/restore', () => HttpResponse.json(makeCloudRestore())),
  // Abrir a música pronta (#175): sem resposta útil por padrão; o teste que depende dela a define.
  http.post('*/api/sessions/:id/open', () =>
    HttpResponse.json({ error: { code: 'not_mocked', message: 'sem mock' } }, { status: 404 }),
  ),
);

export function apiError(status: number, code: string, message: string) {
  return HttpResponse.json({ error: { code, message } }, { status });
}
