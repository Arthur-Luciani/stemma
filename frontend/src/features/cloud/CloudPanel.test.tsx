import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';

import type { CloudStatus } from '../../api/types';
import { makeCloudLibrary, makeCloudStatus, makeDiskUsage } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';
import { StorageMark } from './StorageMark';

const connected: CloudStatus = makeCloudStatus({
  state: 'connected',
  account_email: 'pessoa@gmail.com',
  last_backup_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  library: makeCloudLibrary({
    budget_bytes: 2_000_000_000,
    drive_usage_bytes: 5_000_000_000,
    drive_limit_bytes: 15_000_000_000,
  }),
});

function serve(cloud: CloudStatus = connected) {
  server.use(
    http.get('*/api/cloud', () => HttpResponse.json(cloud)),
    http.get('*/api/system/disk', () =>
      HttpResponse.json(makeDiskUsage({ local_bytes: 1_500_000_000 })),
    ),
  );
}

describe('Google Drive no painel do PC (#190)', () => {
  it('Sobre → Google Drive → Limite de espaço ficam no mesmo diálogo, com URL e voltar', async () => {
    serve();
    const { router } = renderApp('/', { desktop: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Sobre o Stemma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });

    await userEvent.click(
      await within(dialog).findByRole('link', {
        name: 'Abrir o armazenamento na nuvem: pessoa@gmail.com',
      }),
    );
    expect(router.state.location.pathname).toBe('/nuvem');
    expect(await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' })).toBe(dialog);
    expect(
      within(dialog).getByRole('heading', { level: 2, name: 'Armazenamento na nuvem' }),
    ).toBeVisible();

    await userEvent.click(await within(dialog).findByRole('button', { name: 'Alterar o limite' }));
    expect(router.state.location.pathname).toBe('/nuvem/orcamento');
    expect(await screen.findByRole('dialog', { name: 'Limite de espaço no PC' })).toBe(dialog);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    // O ‹ sobe um nível, no mesmo diálogo; o back do navegador faz o mesmo.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Armazenamento na nuvem' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/nuvem');
    });
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('?sobre=1');
    expect(await screen.findByRole('dialog', { name: 'Sobre o Stemma' })).toBe(dialog);
  });

  it('✕ fecha o painel de uma vez, sem deixar entrada que reabra', async () => {
    serve();
    const { router } = renderApp('/', { desktop: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Sobre o Stemma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    await userEvent.click(
      await within(dialog).findByRole('link', { name: /Abrir o armazenamento/ }),
    );
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Alterar o limite' }));
    expect(router.state.location.pathname).toBe('/nuvem/orcamento');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('');
    // Voltar não reabre o Sobre nem o painel: já é o começo do histórico.
    expect(router.state.historyAction).toBe('POP');
  });

  it('o véu fecha o painel (Drive, direto da Biblioteca)', async () => {
    serve();
    const { router } = renderApp('/', { desktop: true });
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await act(() => router.navigate('/nuvem', { state: { panelDepth: 1 } }));
    await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' });
    await userEvent.click(screen.getByTestId('modal-scrim'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/');
  });

  it('link direto para /nuvem abre o painel sobre a Biblioteca; o ‹ cai no Sobre e o Esc sai', async () => {
    serve();
    const { router } = renderApp('/nuvem', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' });
    // A Biblioteca fica por trás, sem foco.
    expect(document.querySelector('[inert]')).not.toBeNull();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Sobre o Stemma' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?sobre=1');
    });
    expect(await screen.findByRole('dialog', { name: 'Sobre o Stemma' })).toBe(dialog);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('Esc num link direto para /nuvem vai para a Biblioteca', async () => {
    serve();
    const { router } = renderApp('/nuvem', { desktop: true });
    await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toBe('');
  });

  it('o atalho de nuvem do app (outra tela) abre o mesmo painel', async () => {
    serve();
    const { router } = renderApp('/', { desktop: true });
    await screen.findByRole('heading', { name: 'Biblioteca' });
    await act(() => router.navigate('/nuvem'));
    expect(await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' })).toBeVisible();
  });

  it('no celular continua tela cheia, sem diálogo', async () => {
    serve();
    const { router } = renderApp('/nuvem');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Armazenamento na nuvem' }),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(await screen.findByRole('button', { name: 'Alterar o limite' }));
    expect(router.state.location.pathname).toBe('/nuvem/orcamento');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Limite de espaço no PC' }),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('o Esc da confirmação de Desconectar não fecha o painel', async () => {
    serve();
    const { router } = renderApp('/nuvem', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Armazenamento na nuvem' });
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Desconectar' }));
    expect(
      await screen.findByRole('dialog', { name: 'Desconectar o Google Drive?' }),
    ).toBeVisible();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Desconectar o Google Drive?' }),
      ).not.toBeInTheDocument();
    });
    expect(router.state.location.pathname).toBe('/nuvem');
    expect(screen.getByRole('dialog', { name: 'Armazenamento na nuvem' })).toBeInTheDocument();
  });
});

describe('Armazenamento unificado (#190)', () => {
  it('o Sobre junta o disco e o Google Drive, com a barra do limite no PC', async () => {
    serve();
    renderApp('/sobre');
    const section = await screen.findByRole('region', { name: 'Armazenamento' });
    expect(await within(section).findByRole('img')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(section).getByRole('progressbar', { name: 'Limite de espaço no PC' }),
      ).toHaveAttribute('aria-valuenow', '75');
    });
    expect(within(section).getByText('1,5 GB de 2,0 GB')).toBeVisible();
  });

  it('o painel mostra as barras do PC e do Drive', async () => {
    serve();
    renderApp('/nuvem');
    expect(await screen.findByRole('progressbar', { name: 'Uso do Google Drive' })).toHaveAttribute(
      'aria-valuenow',
      '33',
    );
    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: 'Usado no PC' })).toHaveAttribute(
        'aria-valuenow',
        '75',
      );
    });
  });

  it('sem limite do Drive, não inventa barra', async () => {
    serve({ ...connected, library: makeCloudLibrary({ drive_usage_bytes: 5_000_000_000 }) });
    renderApp('/nuvem');
    await screen.findByRole('region', { name: 'Músicas na nuvem' });
    expect(screen.queryByRole('progressbar', { name: 'Uso do Google Drive' })).toBeNull();
    expect(screen.getByText('Seu Drive')).toBeVisible();
  });

  it.each(['/sobre', '/nuvem', '/nuvem/orcamento'])(
    'nenhum jargão técnico (MD5, peaks) aparece em %s',
    async (path) => {
      serve({
        ...connected,
        library: makeCloudLibrary({
          issues: [
            {
              session_id: '00000000-0000-4000-8000-00000000abcd',
              session_code: 'ST-042',
              artist: 'A',
              title: 'B',
              kind: 'peaks',
              name: 'vocals',
              remote_state: 'missing',
              error_code: 'cloud_missing',
              message: 'Sumiu do Drive.',
            },
          ],
          issues_total: 1,
        }),
      });
      renderApp(path);
      // Espera o conteúdo da nuvem carregar (a conta, com o problema de "onda" na lista).
      await screen.findAllByText(/pessoa@gmail\.com|Salvar limite/);
      if (path === '/nuvem') await screen.findByText(/Onda Voz/);
      expect(document.body.textContent).not.toMatch(/MD5|peaks/i);
    },
  );
});

describe('Animações (#190)', () => {
  it('só "Enviando" e "Baixando" se mexem na marca da música', () => {
    render(
      <MemoryRouter>
        <StorageMark storage="uploading" />
        <StorageMark storage="downloading" />
        <StorageMark storage="local" />
        <StorageMark storage="local_only" />
        <StorageMark storage="cloud_only" />
        <StorageMark storage="uploading" animate={false} />
      </MemoryRouter>,
    );
    const motion = Array.from(document.querySelectorAll('[data-storage]')).map((el) =>
      el.getAttribute('data-motion'),
    );
    expect(motion).toEqual(['on', 'on', 'off', 'off', 'off', 'off']);
  });

  it('a fila de envio mostra o ícone subindo; parada (Drive cheio), não', async () => {
    serve({ ...connected, library: makeCloudLibrary({ pending_sessions: 2, pending_files: 4 }) });
    const { unmount } = renderApp('/nuvem');
    const queue = (await screen.findByText('Fila de envio')).nextSibling as HTMLElement;
    expect(queue.querySelector('[data-storage="uploading"]')).toHaveAttribute('data-motion', 'on');
    unmount();

    serve({
      ...connected,
      library: makeCloudLibrary({ pending_sessions: 2, uploads_paused: true }),
    });
    renderApp('/nuvem');
    const paused = (await screen.findByText('Fila de envio')).nextSibling as HTMLElement;
    expect(paused.querySelector('[data-storage="uploading"]')).toBeNull();
  });

  it('baixando músicas: o ícone desce enquanto traz do Drive', async () => {
    serve({ ...connected, library: makeCloudLibrary({ fetching_sessions: 2 }) });
    renderApp('/nuvem');
    const status = await screen.findByText('Baixando 2 músicas…');
    expect(status.querySelector('[data-storage="downloading"]')).toHaveAttribute(
      'data-motion',
      'on',
    );
  });

  it('Conferir e enviar agora gira o ícone e marca ocupado enquanto sincroniza', async () => {
    serve();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post('*/api/cloud/sync', async () => {
        await gate;
        return HttpResponse.json(connected);
      }),
    );
    renderApp('/nuvem');
    const button = await screen.findByRole('button', { name: 'Conferir e enviar agora' });
    expect(button).not.toHaveAttribute('aria-busy');

    await userEvent.click(button);
    await waitFor(() => {
      expect(button).toHaveAttribute('aria-busy', 'true');
    });
    expect(button).toBeDisabled();

    release();
    await waitFor(() => {
      expect(button).not.toHaveAttribute('aria-busy');
    });
  });

  it('o backup em andamento deixa o botão ocupado', async () => {
    serve({ ...connected, backup_active: true });
    renderApp('/nuvem');
    expect(await screen.findByRole('button', { name: 'Fazer backup agora' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});
