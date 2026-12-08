import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { SystemUpdate, YtDlpStatus } from '../../api/types';
import { queryKeys } from '../../app/queryKeys';
import {
  makeDiskUsage,
  makeHealth,
  makeSystemUpdate,
  makeUpdateRun,
  makeYtDlpStatus,
} from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';

const available = (overrides: Partial<SystemUpdate> = {}) =>
  makeSystemUpdate({
    latest_version: '1.5.1',
    available: true,
    notes: [
      {
        version: '1.5.1',
        sections: [
          { title: 'Novidades', items: ['atualizar pelo app'] },
          { title: 'Correções', items: ['portas no instalador'] },
        ],
      },
    ],
    ...overrides,
  });

function serveStatus(data: SystemUpdate) {
  server.use(http.get('*/api/system/update', () => HttpResponse.json(data)));
}

function serveYtDlp(data: YtDlpStatus) {
  server.use(http.get('*/api/system/ytdlp', () => HttpResponse.json(data)));
}

const section = (name: string) => screen.getByRole('region', { name });

describe('Sobre o Stemma no celular (/sobre)', () => {
  it('o ⓘ da Biblioteca abre a tela cheia com as seções; o ‹ e o back voltam', async () => {
    serveStatus(makeSystemUpdate({ checked_at: new Date(Date.now() - 3 * 60_000).toISOString() }));
    const { router } = renderApp('/');

    await userEvent.click(await screen.findByRole('link', { name: 'Sobre o Stemma' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sobre o Stemma' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/sobre');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Tela cheia: sem a linha de pé (pílula, Adicionar).
    expect(screen.queryByRole('link', { name: 'Adicionar' })).not.toBeInTheDocument();
    const app = section('Aplicativo');
    expect(within(app).getByText('v1.5.0')).toBeInTheDocument();
    expect(within(app).getByText('instalada no PC')).toBeInTheDocument();
    expect(within(app).getByText(/Verificado há 3 min/)).toBeInTheDocument();
    expect(within(app).getByText('Em dia: é a versão mais recente.')).toBeInTheDocument();
    expect(
      await within(section('Download do YouTube')).findByText('yt-dlp 2025.07.06'),
    ).toBeVisible();
    expect(within(section('Download do YouTube')).getByText('Em dia.')).toBeInTheDocument();
    expect(await within(section('Espaço em disco')).findByRole('img')).toBeInTheDocument();
    expect(within(section('Aparência')).getByRole('radiogroup', { name: 'Tema' })).toBeVisible();

    // O ‹ volta para a Biblioteca, sem empilhar.
    await userEvent.click(screen.getByRole('button', { name: 'Voltar para a biblioteca' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.historyAction).toBe('POP');

    // Back do Android: o mesmo.
    await userEvent.click(await screen.findByRole('link', { name: 'Sobre o Stemma' }));
    await screen.findByRole('heading', { level: 1, name: 'Sobre o Stemma' });
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
    expect(await screen.findByRole('heading', { name: 'Biblioteca' })).toBeInTheDocument();
  });

  it('o chip "vX disponível" do cabeçalho abre o Sobre com as novidades e Atualizar agora', async () => {
    serveStatus(available());
    let posted = 0;
    server.use(
      http.post('*/api/system/update', () => {
        posted += 1;
        serveStatus(available({ last_run: makeUpdateRun() }));
        return HttpResponse.json(makeUpdateRun(), { status: 202 });
      }),
    );
    const { router } = renderApp('/');

    await userEvent.click(await screen.findByRole('link', { name: 'v1.5.1 disponível' }));
    expect(router.state.location.pathname).toBe('/sobre');
    const app = await screen.findByRole('region', { name: 'Aplicativo' });
    expect(within(app).getByText('Novidades da v1.5.1')).toBeInTheDocument();
    expect(within(app).getByText('atualizar pelo app')).toBeInTheDocument();
    expect(within(app).getByText('portas no instalador')).toBeInTheDocument();
    expect(within(app).getByText(/fora do ar por ~1 min/)).toBeInTheDocument();
    expect(within(app).getByRole('button', { name: 'Verificar' })).toBeEnabled();

    await userEvent.click(within(app).getByRole('button', { name: 'Atualizar agora' }));
    expect(await within(app).findByText(/Instalando a v1.5.1/)).toBeInTheDocument();
    expect(posted).toBe(1);
    expect(within(app).getByRole('button', { name: 'Verificar atualizações' })).toBeDisabled();
  });

  it('sem faixas no topo da Biblioteca: só o chip e o ⓘ; yt-dlp atrasado vira um ponto no ⓘ', async () => {
    serveStatus(available());
    serveYtDlp(makeYtDlpStatus({ latest_version: '2025.10.22', available: true, stale: true }));
    renderApp('/');

    expect(
      await screen.findByRole('link', { name: 'Sobre o Stemma · yt-dlp desatualizado' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'v1.5.1 disponível' })).toBeInTheDocument();
    expect(screen.queryByText('Stemma v1.5.1 disponível')).not.toBeInTheDocument();
    expect(screen.queryByText('yt-dlp desatualizado')).not.toBeInTheDocument();
  });

  it('yt-dlp desatualizado: o aviso e Atualizar ficam no Sobre', async () => {
    serveYtDlp(makeYtDlpStatus({ latest_version: '2025.10.22', available: true, stale: true }));
    let posted = 0;
    server.use(
      http.post('*/api/system/ytdlp', () => {
        posted += 1;
        serveYtDlp(
          makeYtDlpStatus({
            latest_version: '2025.10.22',
            available: true,
            last_run: makeUpdateRun({ target_version: '2025.10.22' }),
          }),
        );
        return HttpResponse.json(makeUpdateRun({ target_version: '2025.10.22' }), {
          status: 202,
        });
      }),
    );
    renderApp('/sobre');

    const yt = await screen.findByRole('region', { name: 'Download do YouTube' });
    expect(await within(yt).findByText(/Desatualizado: já saiu a 2025.10.22/)).toBeVisible();
    await userEvent.click(within(yt).getByRole('button', { name: 'Atualizar' }));

    expect(posted).toBe(1);
    expect(await within(yt).findByText('Atualizando o yt-dlp…')).toBeInTheDocument();
  });

  it('yt-dlp com job ativo: Atualizar desabilitado e explica', async () => {
    serveYtDlp(makeYtDlpStatus({ latest_version: '2025.10.22', available: true, active_jobs: 1 }));
    renderApp('/sobre');
    const yt = await screen.findByRole('region', { name: 'Download do YouTube' });
    expect(await within(yt).findByRole('button', { name: 'Atualizar' })).toBeDisabled();
    expect(within(yt).getByText(/Espere o processamento terminar/)).toBeInTheDocument();
  });

  it('disco: barra dividida e legenda com stems, originais, exportações, backups, outros e livre', async () => {
    server.use(
      http.get('*/api/system/disk', () =>
        HttpResponse.json(
          makeDiskUsage({
            stems_bytes: 2_340_000_000,
            sources_bytes: 1_200_000_000,
            exports_bytes: 87_000_000,
            backups_bytes: 300_000,
            free_bytes: 123_400_000_000,
            total_bytes: 500_000_000_000,
            exports_keep: 3,
            backups_keep: 4,
          }),
        ),
      ),
    );
    renderApp('/sobre');

    const disk = await screen.findByRole('region', { name: 'Espaço em disco' });
    expect(await within(disk).findByText('123,4 GB livres de 500,0 GB')).toBeInTheDocument();
    const value = (name: string) =>
      within(disk).getByText(name).closest('div')?.querySelector('dd');
    expect(value('Stems')).toHaveTextContent('2,3 GB');
    expect(value('Originais')).toHaveTextContent('1,2 GB');
    expect(value('Exportações')).toHaveTextContent('87,0 MB');
    expect(value('Backups')).toHaveTextContent('300 kB');
    // Outros = total − livre − o que é do Stemma.
    expect(value('Outros')).toHaveTextContent('373,0 GB');
    expect(value('Livre')).toHaveTextContent('123,4 GB');
    expect(within(disk).getByRole('img')).toHaveAccessibleName(
      'Uso do disco: Stems 2,3 GB, Originais 1,2 GB, Exportações 87,0 MB, Backups 300 kB, Outros 373,0 GB, Livre 123,4 GB',
    );
    expect(within(disk).getByText(/Ficam as 3 exportações .* os 4 backups/)).toBeInTheDocument();
  });

  it('disco: só consulta com o Sobre aberto e avisa quando não consegue medir', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/system/disk', () => {
        calls += 1;
        return apiError(500, 'internal_error', 'Erro');
      }),
    );
    const { router } = renderApp('/');
    await screen.findByRole('heading', { name: 'Biblioteca' });
    expect(calls).toBe(0);

    await act(() => router.navigate('/sobre'));
    expect(await screen.findByText(/Não foi possível medir o espaço/)).toBeInTheDocument();
  });

  it('tema: Automático por padrão; Escuro fica salvo e vale no <html>', async () => {
    renderApp('/sobre');
    const group = await screen.findByRole('radiogroup', { name: 'Tema' });
    expect(within(group).getByRole('radio', { name: 'Automático' })).toBeChecked();

    await userEvent.click(within(group).getByRole('radio', { name: 'Escuro' }));
    expect(within(group).getByRole('radio', { name: 'Escuro' })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('stemma.theme')).toBe('dark');
  });

  it('driver da NVIDIA antigo: avisa na seção Separação de stems com o texto do instalador', async () => {
    server.use(http.get('*/health', () => HttpResponse.json(makeHealth({ gpu: 'driver_old' }))));
    renderApp('/sobre');

    const alert = await within(
      await screen.findByRole('region', { name: 'Separação de stems' }),
    ).findByRole('alert');
    expect(alert).toHaveTextContent('O driver da NVIDIA deste PC é antigo demais para o separador');
    expect(alert).toHaveTextContent(/versão 528\.33 ou mais nova/);
    expect(alert).toHaveTextContent(/separa na CPU, bem mais devagar/);
  });

  it('GPU em dia, sem GPU ou sonda rodando: sem a seção Separação de stems', async () => {
    for (const gpu of ['ok', 'unavailable', 'unknown'] as const) {
      let served = false;
      server.use(
        http.get('*/health', () => {
          served = true;
          return HttpResponse.json(makeHealth({ gpu }));
        }),
      );
      const { unmount } = renderApp('/sobre');
      await screen.findByRole('region', { name: 'Aplicativo' });
      await waitFor(() => {
        expect(served).toBe(true);
      });
      // Deixa a resposta chegar ao React antes de conferir que a seção não aparece.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      expect(screen.queryByRole('region', { name: 'Separação de stems' })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('link antigo ?atualizacao=1 leva para /sobre', async () => {
    const { router } = renderApp('/?atualizacao=1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sobre o Stemma' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/sobre');
    expect(router.state.historyAction).toBe('REPLACE');
  });
});

describe('Sobre o Stemma no PC (?sobre=1)', () => {
  it('o ⓘ da topbar abre o diálogo de duas colunas; Esc e o back fecham', async () => {
    const { router } = renderApp('/', { desktop: true });

    await userEvent.click(await screen.findByRole('button', { name: 'Sobre o Stemma' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    expect(router.state.location.search).toBe('?sobre=1');
    for (const name of ['Aplicativo', 'Download do YouTube', 'Espaço em disco', 'Aparência'])
      expect(within(dialog).getByRole('region', { name })).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(router.state.location.search).toBe('');

    // O back do navegador também fecha.
    await userEvent.click(screen.getByRole('button', { name: 'Sobre o Stemma' }));
    await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    await act(() => router.navigate(-1));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('o chip da topbar abre o diálogo; Atualizar agora dispara e o chip acompanha', async () => {
    serveStatus(available());
    server.use(
      http.post('*/api/system/update', () => {
        serveStatus(available({ last_run: makeUpdateRun() }));
        return HttpResponse.json(makeUpdateRun(), { status: 202 });
      }),
    );
    renderApp('/', { desktop: true });

    await userEvent.click(await screen.findByRole('button', { name: 'v1.5.1 disponível' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Atualizar agora' }));

    expect(await within(dialog).findByText(/Instalando a v1.5.1/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Atualizando…' })).toBeInTheDocument();
  });

  it('em dia, o chip da topbar mostra a versão instalada e também abre o Sobre (#114)', async () => {
    serveStatus(makeSystemUpdate());
    const { router } = renderApp('/', { desktop: true });

    const chip = await screen.findByRole('button', { name: 'Stemma v1.5.0 · Sobre o Stemma' });
    expect(chip).toHaveTextContent('v1.5.0');
    await userEvent.click(chip);
    expect(await screen.findByRole('dialog', { name: 'Sobre o Stemma' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?sobre=1');
  });

  it('o ✕ fecha', async () => {
    renderApp('/?sobre=1', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    await userEvent.click(within(dialog).getByRole('button', { name: /Fechar/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('/sobre no PC abre o diálogo sobre a Biblioteca; ?atualizacao=1 também', async () => {
    const first = renderApp('/sobre', { desktop: true });
    expect(await screen.findByRole('dialog', { name: 'Sobre o Stemma' })).toBeInTheDocument();
    expect(first.router.state.location.pathname).toBe('/');
    expect(first.router.state.location.search).toBe('?sobre=1');
    first.unmount();

    const legacy = renderApp('/?atualizacao=1', { desktop: true });
    expect(await screen.findByRole('dialog', { name: 'Sobre o Stemma' })).toBeInTheDocument();
    expect(legacy.router.state.location.search).toBe('?sobre=1');
  });

  it('com job ativo, Atualizar agora fica desabilitado e explica', async () => {
    serveStatus(available({ active_jobs: 2 }));
    renderApp('/?sobre=1', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    expect(await within(dialog).findByRole('button', { name: 'Atualizar agora' })).toBeDisabled();
    expect(within(dialog).getByText(/Há 2 músicas sendo processadas/)).toBeInTheDocument();
  });

  it('instalação sem a tarefa: explica e não oferece o botão', async () => {
    serveStatus(available({ can_update: false }));
    renderApp('/?sobre=1', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    expect(await within(dialog).findByText(/não atualiza pelo app/)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Atualizar agora' }),
    ).not.toBeInTheDocument();
  });

  it('falha anterior mostra o motivo e que a versão atual continua no ar', async () => {
    serveStatus(
      available({
        last_run: makeUpdateRun({
          state: 'failed',
          message: 'Não foi possível iniciar a atualização: Acesso negado.',
          finished_at: new Date().toISOString(),
        }),
      }),
    );
    renderApp('/?sobre=1', { desktop: true });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não deu certo');
    expect(alert).toHaveTextContent('Acesso negado. A v1.5.0 continua no ar.');
    expect(screen.getByRole('button', { name: 'Atualizar agora' })).toBeEnabled();
  });

  it('servidor fora do ar durante a atualização: continua em "Instalando"', async () => {
    serveStatus(available({ last_run: makeUpdateRun() }));
    const { client } = renderApp('/?sobre=1', { desktop: true });
    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    expect(await within(dialog).findByText(/Instalando a v1.5.1/)).toBeInTheDocument();

    server.use(http.get('*/api/system/update', () => HttpResponse.error()));
    await client.refetchQueries({ queryKey: queryKeys.systemUpdate });
    expect(within(dialog).getByText(/Instalando a v1.5.1/)).toBeInTheDocument();
  });

  it('terminou: mostra a versão nova e some o chip', async () => {
    serveStatus(
      makeSystemUpdate({
        current_version: '1.5.1',
        latest_version: '1.5.1',
        last_run: makeUpdateRun({ state: 'succeeded', finished_at: new Date().toISOString() }),
      }),
    );
    renderApp('/?sobre=1', { desktop: true });
    expect(await screen.findByText('Stemma atualizado para a v1.5.1.')).toBeInTheDocument();
    expect(screen.queryByText(/disponível/)).not.toBeInTheDocument();
  });

  it('Verificar: versão nova aparece na hora, no chip também', async () => {
    serveStatus(makeSystemUpdate());
    server.use(http.post('*/api/system/update/check', () => HttpResponse.json(available())));
    renderApp('/?sobre=1', { desktop: true });

    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    expect(await within(dialog).findByText('Em dia: é a versão mais recente.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verificar atualizações' }));

    expect(await within(dialog).findByText('atualizar pelo app')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Atualizar agora' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'v1.5.1 disponível' })).toBeInTheDocument();
  });

  it('Verificar sem conseguir consultar o GitHub: avisa e segue funcionando', async () => {
    serveStatus(makeSystemUpdate());
    server.use(
      http.post('*/api/system/update/check', () =>
        HttpResponse.json(makeSystemUpdate({ check: 'unavailable', checked_at: null })),
      ),
    );
    renderApp('/?sobre=1', { desktop: true });

    const dialog = await screen.findByRole('dialog', { name: 'Sobre o Stemma' });
    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Verificar atualizações' }),
    );
    expect(await within(dialog).findByText(/Não foi possível verificar/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Verificar atualizações' })).toBeEnabled();
  });
});
