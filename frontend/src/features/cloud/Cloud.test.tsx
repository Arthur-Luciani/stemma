import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { CloudStatus } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { makeCloudLibrary, makeCloudStatus } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';
import { deviceLabel } from './status';

function serveCloud(data: CloudStatus) {
  server.use(http.get('*/api/cloud', () => HttpResponse.json(data)));
}

const connecting = makeCloudStatus({
  state: 'connecting',
  user_code: 'ABCD-EFGH',
  verification_url: 'https://www.google.com/device',
  code_expires_at: '2026-12-08T14:32:00Z',
});

const connected = makeCloudStatus({
  state: 'connected',
  account_email: 'pessoa@gmail.com',
  account_name: 'Pessoa',
  connected_at: '2026-12-08T12:00:00Z',
  last_backup_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  last_backup_size: 1_200_000,
});

describe('Armazenamento na nuvem', () => {
  it('o Sobre mostra o estado e leva à tela /nuvem; o ‹ volta', async () => {
    const { router } = renderApp('/sobre');
    const section = await screen.findByRole('region', { name: 'Armazenamento' });

    await userEvent.click(
      await within(section).findByRole('link', {
        name: 'Abrir o armazenamento na nuvem: Desconectado',
      }),
    );

    expect(router.state.location.pathname).toBe('/nuvem');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Armazenamento na nuvem' }),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Sobre o Stemma' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/sobre');
    });
  });

  it('no PC, a linha da nuvem fica no diálogo do Sobre', async () => {
    serveCloud(connected);
    renderApp('/?sobre=1', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    expect(
      await within(dialog).findByRole('link', {
        name: 'Abrir o armazenamento na nuvem: pessoa@gmail.com',
      }),
    ).toHaveAttribute('href', '/nuvem');
  });

  it('indisponível nesta instalação, sem Conectar', async () => {
    serveCloud(makeCloudStatus({ available: false }));
    renderApp('/nuvem');
    expect(await screen.findByText('Indisponível nesta instalação')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Conectar Google Drive' })).not.toBeInTheDocument();
  });

  it('Conectar mostra o código, o link google.com/device e o QR; Cancelar desconecta', async () => {
    let calls = 0;
    server.use(
      http.post('*/api/cloud/connect', () => {
        calls += 1;
        return HttpResponse.json(connecting);
      }),
      http.post('*/api/cloud/disconnect', () => HttpResponse.json(makeCloudStatus())),
    );
    renderApp('/nuvem');

    await userEvent.click(await screen.findByRole('button', { name: 'Conectar Google Drive' }));

    expect(calls).toBe(1);
    expect(await screen.findByText('Esperando a autorização no Google…')).toBeVisible();
    expect(screen.getByLabelText('Código')).toHaveTextContent('ABCD-EFGH');
    const link = screen.getByRole('link', { name: 'Abrir google.com/device em outra aba' });
    expect(link).toHaveAttribute('href', 'https://www.google.com/device');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveTextContent('google.com/device');
    expect(screen.getByRole('img', { name: 'QR code de google.com/device' })).toBeInTheDocument();
    expect(screen.getByText(/O código vale até \d\d:\d\d\./)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('button', { name: 'Conectar Google Drive' })).toBeVisible();
  });

  it('a autorização chega pelo cloud.updated: conectado como o e-mail', async () => {
    serveCloud(connecting);
    const { client } = renderApp('/nuvem');
    await screen.findByLabelText('Código');

    act(() => {
      client.setQueryData(queryKeys.cloud, connected);
    });

    expect(await screen.findByText('pessoa@gmail.com')).toBeVisible();
    expect(screen.getByText('Conectado como')).toBeInTheDocument();
    expect(screen.getByText('há 5 min')).toBeInTheDocument();
    expect(screen.getByText(/1,2 MB/)).toBeInTheDocument();
    expect(screen.getByText(/Ficam os 7 backups mais novos/)).toBeInTheDocument();
  });

  it('Fazer backup agora e o backup em andamento', async () => {
    serveCloud(connected);
    server.use(
      http.post('*/api/cloud/backup', () =>
        HttpResponse.json({ ...connected, backup_active: true }),
      ),
    );
    renderApp('/nuvem');

    await userEvent.click(await screen.findByRole('button', { name: 'Fazer backup agora' }));

    expect(await screen.findByText('Fazendo backup…')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Fazer backup agora' })).toBeDisabled();
  });

  it('mostra o último erro (sem internet) com a conta conectada', async () => {
    serveCloud({
      ...connected,
      last_error_code: 'cloud_offline',
      last_error_message:
        'Sem conexão com o Google Drive. O backup espera e tenta de novo sozinho.',
    });
    renderApp('/nuvem');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Sem conexão com o Google Drive/);
  });

  it('Desconectar pede confirmação', async () => {
    serveCloud(connected);
    let calls = 0;
    server.use(
      http.post('*/api/cloud/disconnect', () => {
        calls += 1;
        return HttpResponse.json(makeCloudStatus());
      }),
    );
    renderApp('/nuvem');

    await userEvent.click(await screen.findByRole('button', { name: 'Desconectar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Desconectar o Google Drive?' });
    expect(
      within(dialog).getByText(/Os backups e as músicas que já estão no Drive continuam lá/),
    ).toBeVisible();
    expect(calls).toBe(0);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Desconectar' }));

    expect(calls).toBe(1);
    expect(await screen.findByRole('button', { name: 'Conectar Google Drive' })).toBeVisible();
  });

  it('precisa conectar de novo', async () => {
    serveCloud({
      ...connected,
      state: 'needs_reauth',
      last_error_code: 'cloud_needs_reauth',
      last_error_message: 'O Google pediu para conectar a conta de novo.',
    });
    server.use(http.post('*/api/cloud/connect', () => HttpResponse.json(connecting)));
    renderApp('/nuvem');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O Google pediu para conectar a conta de novo',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Conectar de novo' }));
    expect(await screen.findByLabelText('Código')).toHaveTextContent('ABCD-EFGH');
  });

  it('pausada porque o Drive passou para outro PC', async () => {
    serveCloud({
      ...connected,
      state: 'paused',
      last_error_code: 'cloud_other_install',
      last_error_message: 'Esta biblioteca na nuvem passou para outro PC.',
    });
    renderApp('/nuvem');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Sincronia pausada');
    expect(alert).toHaveTextContent('passou para outro PC');
    expect(screen.getByRole('button', { name: 'Desconectar' })).toBeVisible();
  });

  it('erro ao conectar vira toast', async () => {
    server.use(
      http.post('*/api/cloud/connect', () =>
        apiError(503, 'cloud_offline', 'Sem conexão com o Google Drive.'),
      ),
    );
    renderApp('/nuvem');
    await userEvent.click(await screen.findByRole('button', { name: 'Conectar Google Drive' }));
    expect(await screen.findByText('Sem conexão com o Google Drive.')).toBeVisible();
  });

  it('deviceLabel tira o esquema e o www', () => {
    expect(deviceLabel('https://www.google.com/device')).toBe('google.com/device');
    expect(deviceLabel('https://google.com/device/')).toBe('google.com/device');
  });
});

describe('Músicas na nuvem (#174)', () => {
  it('mostra o uso, a fila, a última conferência e o que deu errado', async () => {
    serveCloud({
      ...connected,
      library: makeCloudLibrary({
        cloud_bytes: 1_500_000_000,
        cloud_files: 42,
        pending_sessions: 3,
        pending_files: 11,
        pending_bytes: 250_000_000,
        trash_pending: 2,
        drive_usage_bytes: 5_000_000_000,
        drive_limit_bytes: 15_000_000_000,
        last_reconcile_at: new Date(Date.now() - 10 * 60_000).toISOString(),
        issues: [
          {
            session_id: '00000000-0000-4000-8000-00000000abcd',
            session_code: 'ST-042',
            artist: 'Nelly Furtado',
            title: 'Do It',
            kind: 'stem',
            name: 'vocals',
            remote_state: 'missing',
            error_code: 'cloud_missing',
            message: 'Sumiu do Drive e não está mais no PC.',
          },
        ],
        issues_total: 4,
      }),
    });
    renderApp('/nuvem');

    const section = await screen.findByRole('region', { name: 'Músicas na nuvem' });
    expect(within(section).getByText('No Drive').nextSibling).toHaveTextContent('42 arquivos');
    // O Drive tem barra própria (limite conhecido): 5,0 GB de 15,0 GB.
    const drive = within(section).getByRole('progressbar', { name: 'Uso do Google Drive' });
    expect(drive).toHaveAttribute('aria-valuenow', '33');
    expect(within(section).getByText('5,0 GB de 15,0 GB')).toBeVisible();
    expect(within(section).getByText('Fila de envio').nextSibling).toHaveTextContent(
      '3 músicas faltam · 11 arquivos',
    );
    expect(within(section).getByText(/2 arquivos de músicas excluídas/)).toBeVisible();
    const issues = within(section).getByText('Problemas').nextSibling as HTMLElement;
    expect(issues).toHaveTextContent('Do It · Nelly Furtado');
    expect(issues).toHaveTextContent('Faixa Voz: Sumiu do Drive e não está mais no PC.');
    expect(within(section).getByText('E mais 3.')).toBeVisible();
    expect(within(section).queryByRole('alert')).toBeNull();
  });

  it('fila vazia: tudo enviado; a legenda fica recolhida até pedir', async () => {
    serveCloud(connected);
    renderApp('/nuvem');
    const section = await screen.findByRole('region', { name: 'Músicas na nuvem' });
    expect(within(section).getByText('Fila de envio').nextSibling).toHaveTextContent(
      'Tudo enviado',
    );
    expect(within(section).getByText('Ainda não conferido')).toBeVisible();

    const toggle = within(section).getByRole('button', { name: 'O que significa cada ícone?' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(section).queryByText('Só no Drive; volta para o PC quando você abrir.'),
    ).not.toBeVisible();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Uma grade ícone + significado, com os cinco estados (inclusive "Baixando").
    const legend = document.getElementById(
      toggle.getAttribute('aria-controls') ?? '',
    ) as HTMLElement;
    const rows = within(legend).getAllByRole('term');
    expect(
      rows.map((row) => row.querySelector('[data-storage]')?.getAttribute('data-storage')),
    ).toEqual(['local', 'uploading', 'downloading', 'local_only', 'cloud_only']);
    expect(rows.map((row) => row.textContent.replace(/^[a-z_]+/, ''))).toEqual([
      'Na nuvem',
      'Enviando',
      'Baixando',
      'Só no PC',
      'Só na nuvem',
    ]);
    expect(within(section).getByText('Está voltando do Drive para o PC.')).toBeVisible();
    // Na legenda os ícones ficam parados.
    for (const row of rows) {
      expect(row.querySelector('[data-storage]')).toHaveAttribute('data-motion', 'off');
    }
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('Drive cheio: avisa, pausa e o Tentar de novo retoma', async () => {
    const full = {
      ...connected,
      last_error_code: 'cloud_quota_exceeded',
      last_error_message:
        'Seu Drive está cheio. Libere espaço no Google Drive para continuar os envios.',
      library: makeCloudLibrary({ uploads_paused: true, pending_sessions: 1, pending_files: 6 }),
    };
    serveCloud(full);
    let calls = 0;
    server.use(
      http.post('*/api/cloud/sync', () => {
        calls += 1;
        return HttpResponse.json({ ...connected, library: makeCloudLibrary() });
      }),
    );
    renderApp('/nuvem');

    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent('Seu Drive está cheio');
    expect(alerts[0]).toHaveTextContent('Os envios estão pausados');

    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(calls).toBe(1);
    expect(await screen.findByRole('button', { name: 'Conferir e enviar agora' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a fila acompanha o estado da nuvem ao vivo', async () => {
    serveCloud(connected);
    const { client } = renderApp('/nuvem');
    const section = await screen.findByRole('region', { name: 'Músicas na nuvem' });
    act(() => {
      client.setQueryData(queryKeys.cloud, {
        ...connected,
        library: makeCloudLibrary({ pending_sessions: 1, pending_files: 2, pending_bytes: 1024 }),
      });
    });
    await waitFor(() => {
      expect(within(section).getByText('Fila de envio').nextSibling).toHaveTextContent(
        '1 música falta',
      );
    });
  });
});
