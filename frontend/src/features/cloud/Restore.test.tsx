import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { CloudRestore, CloudStatus } from '../../api/types';
import { apiError, server } from '../../test/server';
import {
  makeCloudLibrary,
  makeCloudRestore,
  makeCloudStatus,
  makeDiskUsage,
} from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { finishingPct, restorePhase } from './restore';

const connected: CloudStatus = makeCloudStatus({
  state: 'connected',
  account_email: 'pessoa@gmail.com',
  library: makeCloudLibrary({ budget_bytes: 2_000_000_000 }),
});

const offer: CloudRestore = makeCloudRestore({
  state: 'offer',
  backup_at: '2026-12-07T15:30:00Z',
  sessions: 312,
});

function serve(restore: CloudRestore, cloud: CloudStatus = connected) {
  server.use(
    http.get('*/api/cloud', () => HttpResponse.json(cloud)),
    http.get('*/api/cloud/restore', () => HttpResponse.json(restore)),
    http.get('*/api/system/disk', () => HttpResponse.json(makeDiskUsage())),
  );
}

describe('Restaurar da nuvem: a oferta (#176)', () => {
  it('com o banco vazio e um backup no Drive, a tela de nuvem oferece restaurar', async () => {
    serve(offer);
    renderApp('/nuvem');

    const card = await screen.findByRole('region', { name: 'Restaurar da nuvem' });
    expect(within(card).getByText('Há uma cópia da sua biblioteca no Google Drive')).toBeVisible();
    expect(within(card).getByText('312 músicas')).toBeVisible();
    expect(within(card).getByText('Cópia feita em')).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Restaurar da nuvem' })).toBeVisible();
    // Linguagem de gente: nenhum termo técnico na oferta.
    expect(card.textContent).not.toMatch(/MD5|peaks|manifest|alembic|banco/i);
  });

  it('com músicas na biblioteca (nada a oferecer), o cartão não aparece', async () => {
    serve(makeCloudRestore({ state: 'none' }));
    renderApp('/nuvem');

    expect(await screen.findByText('Fazer backup agora')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Restaurar da nuvem' })).not.toBeInTheDocument();
  });

  it('o backup de uma versão mais nova pede para atualizar, sem botão de restaurar', async () => {
    serve(makeCloudRestore({ state: 'needs_update', backup_at: offer.backup_at, sessions: 3 }));
    renderApp('/nuvem');

    const card = await screen.findByRole('region', { name: 'Restaurar da nuvem' });
    expect(within(card).getByText('Atualize o Stemma antes de restaurar')).toBeVisible();
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
  });

  it('Restaurar da nuvem abre a tela do andamento, com URL própria', async () => {
    serve(offer);
    const { router } = renderApp('/nuvem');

    await userEvent.click(await screen.findByRole('button', { name: 'Restaurar da nuvem' }));

    expect(router.state.location.pathname).toBe('/nuvem/restaurar');
    expect(await screen.findByRole('button', { name: 'Restaurar agora' })).toBeVisible();
  });

  it('no PC a restauração abre no mesmo painel do Google Drive', async () => {
    serve(offer);
    const { router } = renderApp('/nuvem', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' });

    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Restaurar da nuvem' }),
    );

    expect(router.state.location.pathname).toBe('/nuvem/restaurar');
    expect(await screen.findByRole('dialog', { name: 'Restaurar da nuvem' })).toBe(dialog);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    // O ‹ volta para o Google Drive, no mesmo painel.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Armazenamento na nuvem' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/nuvem');
    });
  });
});

describe('Restaurar da nuvem: o andamento (#176)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('baixa, reinicia, reconecta quando o /health volta e termina', async () => {
    let restore: CloudRestore | Response = offer;
    let healthUp = true;
    let healthCalls = 0;
    let posts = 0;
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(connected)),
      http.get('*/api/cloud/restore', () =>
        restore instanceof Response ? restore : HttpResponse.json(restore),
      ),
      http.post('*/api/cloud/restore', () => {
        posts += 1;
        restore = makeCloudRestore({ ...offer, state: 'downloading', progress: 40 });
        return HttpResponse.json(restore);
      }),
      http.get('*/health', () => {
        healthCalls += 1;
        return healthUp ? HttpResponse.json({ status: 'ok' }) : HttpResponse.error();
      }),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    renderApp('/nuvem/restaurar');

    await user.click(await screen.findByRole('button', { name: 'Restaurar agora' }));
    expect(posts).toBe(1);

    // 1. Baixando a cópia: a barra mostra o andamento.
    const bar = await screen.findByRole('progressbar', { name: 'Baixando a cópia da nuvem' });
    expect(bar).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText('Não feche o Stemma nem desligue o PC.')).toBeVisible();

    // 2. O serviço sai do ar (reinício): a tela espera, sem erro nem tela quebrada.
    healthUp = false;
    restore = HttpResponse.error();
    await act(() => vi.advanceTimersByTimeAsync(1700));
    expect(await screen.findByText('Reiniciando o Stemma')).toBeVisible();
    expect(screen.getByText(/leva cerca de um minuto/)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Enquanto espera, a tela pergunta ao /health se o serviço voltou.
    await act(() => vi.advanceTimersByTimeAsync(1600));
    expect(healthCalls).toBeGreaterThan(0);

    // 3. O /health volta com o banco já trocado: a tela segue sozinha para as capas e ondas.
    healthUp = true;
    restore = makeCloudRestore({
      state: 'finishing',
      sessions: 312,
      files_done: 30,
      files_total: 120,
    });
    await act(() => vi.advanceTimersByTimeAsync(3200));
    const finishing = await screen.findByRole('progressbar', { name: 'Trazendo capas e ondas' });
    expect(finishing).toHaveAttribute('aria-valuenow', '25');
    expect(screen.getByText('30 de 120 arquivos')).toBeVisible();

    // 4. Terminou: a oferta sumiu porque a biblioteca já tem músicas.
    restore = makeCloudRestore({ state: 'none', sessions: null });
    await act(() => vi.advanceTimersByTimeAsync(1700));
    expect(await screen.findByText('Biblioteca restaurada')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ver a biblioteca' })).toBeVisible();
  });

  it('mostra o motivo quando a restauração não deu certo e deixa tirar o aviso', async () => {
    let dismissed = false;
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(connected)),
      http.get('*/api/cloud/restore', () =>
        HttpResponse.json(
          dismissed
            ? offer
            : makeCloudRestore({
                state: 'failed',
                error_code: 'restore_needs_update',
                error_message:
                  'Este backup é de uma versão mais nova do Stemma. Atualize o Stemma antes de restaurar.',
              }),
        ),
      ),
      http.delete('*/api/cloud/restore/error', () => {
        dismissed = true;
        return HttpResponse.json(offer);
      }),
    );
    renderApp('/nuvem/restaurar');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Não deu para restaurar')).toBeVisible();
    expect(within(alert).getByText(/Atualize o Stemma antes de restaurar/)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    expect(await screen.findByRole('button', { name: 'Restaurar agora' })).toBeVisible();
  });

  it('a API recusa restaurar com músicas na biblioteca e a tela mostra o aviso', async () => {
    server.use(
      http.get('*/api/cloud', () => HttpResponse.json(connected)),
      http.get('*/api/cloud/restore', () => HttpResponse.json(offer)),
      http.post('*/api/cloud/restore', () =>
        apiError(
          409,
          'restore_library_not_empty',
          'Já existem músicas nesta biblioteca, então nada foi trocado.',
        ),
      ),
    );
    renderApp('/nuvem/restaurar');

    await userEvent.click(await screen.findByRole('button', { name: 'Restaurar agora' }));

    expect(await screen.findByText(/Já existem músicas nesta biblioteca/)).toBeVisible();
    // Continua na oferta (nada começou).
    expect(screen.getByRole('button', { name: 'Restaurar agora' })).toBeVisible();
  });

  it('sem oferta nem restauração em andamento, explica que não há o que restaurar', async () => {
    serve(makeCloudRestore({ state: 'none' }));
    renderApp('/nuvem/restaurar');

    expect(await screen.findByText('Não há nada para restaurar')).toBeVisible();
  });
});

describe('fases da restauração', () => {
  it('sem resposta depois de começar é reiniciando; sem oferta depois de começar é pronto', () => {
    expect(restorePhase({ restore: undefined, offline: true, seen: 'running' })).toBe('restarting');
    expect(restorePhase({ restore: undefined, offline: true, seen: 'none' })).toBe('loading');
    expect(restorePhase({ restore: makeCloudRestore(), offline: false, seen: 'running' })).toBe(
      'done',
    );
    expect(restorePhase({ restore: makeCloudRestore(), offline: false, seen: 'none' })).toBe(
      'nothing',
    );
    expect(restorePhase({ restore: offer, offline: false, seen: 'none' })).toBe('offer');
  });

  it('o andamento das capas e ondas vai de 0 a 100', () => {
    expect(finishingPct(undefined)).toBe(0);
    expect(finishingPct(makeCloudRestore({ files_done: 0, files_total: 0 }))).toBe(0);
    expect(finishingPct(makeCloudRestore({ files_done: 30, files_total: 120 }))).toBe(25);
    expect(finishingPct(makeCloudRestore({ files_done: 200, files_total: 120 }))).toBe(100);
  });
});
