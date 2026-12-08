import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { CloudStatus } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import { makeCloudStatus } from '../../test/fixtures';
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
    const section = await screen.findByRole('region', { name: 'Armazenamento na nuvem' });

    await userEvent.click(
      within(section).getByRole('link', { name: 'Abrir o armazenamento na nuvem: Desconectado' }),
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
    expect(within(dialog).getByText(/Os backups que já estão no Drive continuam lá/)).toBeVisible();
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
