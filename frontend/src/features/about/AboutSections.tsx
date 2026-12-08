import { Link } from 'react-router';

import type { CloudLibrary, DiskUsage, SystemUpdate } from '../../api/types';
import { formatAgo, formatBytes } from '../../lib/format';
import { type ThemePreference, useThemePreference } from '../../lib/theme';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { Icon } from '../../ui/Icon';
import { LogoMark } from '../../ui/Logo';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Spinner } from '../../ui/Spinner';
import { useCloud } from '../cloud/hooks';
import { cloudSummary, cloudView } from '../cloud/status';
import { UsageMeter } from '../cloud/UsageMeter';
import { usePanelEntryState } from '../cloud/panel';
import { usePcUsage } from '../cloud/usage';
import { useAddLinkState } from '../library/background';
import { useDiskUsage } from '../disk/hooks';
import { useHealth } from '../health/hooks';
import { useCheckUpdate, useStartUpdate, useSystemUpdate } from '../update/hooks';
import { updateView } from '../update/status';
import { useStartYtDlpUpdate, useYtDlp } from '../ytdlp/hooks';
import { ytdlpView } from '../ytdlp/status';
import styles from './About.module.css';
import { diskParts } from './disk';

function SectionHead({ id, title, aside }: { id: string; title: string; aside?: string | null }) {
  return (
    <div className={styles.sectionHead}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {aside && <span className={styles.aside}>{aside}</span>}
    </div>
  );
}

/** Aplicativo: versão instalada, novidades, Verificar e Atualizar agora (F5c, ADR 0015). */
export function AppSection() {
  const { data } = useSystemUpdate();
  const check = useCheckUpdate();
  const start = useStartUpdate();
  if (!data) return null;

  const view = updateView(data);
  const available = view.kind === 'available';
  const offer = available && data.can_update;
  const checkedText = check.isPending
    ? strings.update.checking
    : data.checked_at
      ? strings.update.checkedAgo(formatAgo(data.checked_at))
      : null;
  const installed = view.kind === 'updated' ? view.version : data.current_version;

  return (
    <section aria-labelledby="about-app" className={styles.section}>
      <SectionHead id="about-app" title={strings.about.app} aside={checkedText} />
      <div className={cx(styles.card, styles.appCard, available && styles.framed)}>
        <div className={styles.versionRow}>
          <LogoMark size={40} />
          <div className={styles.versionText}>
            <span className={styles.version}>v{installed}</span>
            <span className={styles.muted}>{strings.about.installedHere}</span>
          </div>
          {available && (
            <span className={styles.badge}>{strings.update.available(view.target)}</span>
          )}
        </div>

        {available && (
          <>
            {view.lastFailure && (
              <div className={styles.bad} role="alert">
                <Icon name="error" size={20} />
                <div>
                  <p className={styles.strong}>{strings.update.failed}</p>
                  <p>{view.lastFailure}</p>
                </div>
              </div>
            )}
            <Notes data={data} target={view.target} />
            {data.can_update ? (
              <>
                <p className={styles.muted}>{strings.update.downtime}</p>
                {data.active_jobs > 0 && (
                  <p className={styles.warn}>{strings.update.jobsActive(data.active_jobs)}</p>
                )}
              </>
            ) : (
              <p className={styles.muted}>{strings.update.notSupported}</p>
            )}
          </>
        )}
        {view.kind === 'running' && (
          <p className={styles.progress} role="status">
            <Spinner size={18} />
            <span>{strings.update.updatingDetail(view.target)}</span>
          </p>
        )}
        {view.kind === 'updated' && (
          <div className={styles.good} role="status">
            <Icon name="check_circle" size={20} />
            <div>
              <p className={styles.strong}>{strings.update.updated(view.version)}</p>
              <p>{strings.update.updatedHint}</p>
            </div>
          </div>
        )}
        {view.kind === 'upToDate' && <p className={styles.muted}>{strings.about.upToDate}</p>}
        {view.kind === 'unknown' && <p className={styles.muted}>{strings.update.checkFailed}</p>}

        <div className={styles.buttons}>
          <Button
            variant="secondary"
            size="lg"
            icon="refresh"
            className={cx(!offer && styles.grow)}
            disabled={check.isPending || view.kind === 'running'}
            onClick={() => {
              check.mutate();
            }}
          >
            {check.isPending
              ? strings.update.checking
              : offer
                ? strings.about.check
                : strings.about.checkLong}
          </Button>
          {offer && (
            <Button
              variant="primary"
              size="lg"
              className={styles.grow}
              disabled={data.active_jobs > 0 || start.isPending}
              onClick={() => {
                start.mutate();
              }}
            >
              {strings.about.updateNow}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function Notes({ data, target }: { data: SystemUpdate; target: string }) {
  const several = data.notes.length > 1;
  const empty = data.notes.every((release) => release.sections.length === 0);
  return (
    <section className={styles.notes} aria-label={strings.update.notes}>
      <h3 className={styles.notesTitle}>{strings.about.notesOf(target)}</h3>
      {empty ? (
        <p className={styles.muted}>{strings.update.noNotes}</p>
      ) : (
        data.notes.map((release) => (
          <div key={release.version} className={styles.release}>
            {several && <h4 className={styles.releaseVersion}>v{release.version}</h4>}
            {release.sections.map((section, sectionIndex) => (
              // Títulos e itens podem se repetir (dois commits iguais): a posição entra na key.
              <div key={`${String(sectionIndex)}-${section.title}`}>
                <p className={styles.releaseSection}>{section.title}</p>
                <ul className={styles.items}>
                  {section.items.map((item, itemIndex) => (
                    <li key={`${String(itemIndex)}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))
      )}
    </section>
  );
}

/**
 * Separação de stems: só aparece com o driver da NVIDIA antigo demais para o torch (`gpu:
 * "driver_old"` no /health, ADR 0031), com o mesmo texto do instalador.
 */
export function GpuSection() {
  const { data } = useHealth();
  if (data?.gpu !== 'driver_old') return null;
  return (
    <section aria-labelledby="about-gpu" className={styles.section}>
      <SectionHead id="about-gpu" title={strings.about.separation} />
      <div className={styles.bad} role="alert">
        <Icon name="warning" size={20} />
        <div>
          <p className={styles.strong}>{strings.about.driverOld}</p>
          <p>{strings.about.driverOldHint}</p>
        </div>
      </div>
    </section>
  );
}

/** Download do YouTube: versão do yt-dlp, aviso de desatualizado e Atualizar (ADR 0016). */
export function YtDlpSection() {
  const { data } = useYtDlp();
  const start = useStartYtDlpUpdate();
  if (!data) return null;

  const view = ytdlpView(data);
  const offer = view.kind === 'available' && data.can_update;
  const busy = data.active_jobs > 0;
  let note: string;
  let warn = false;
  switch (view.kind) {
    case 'available':
      note =
        view.lastFailure ??
        (data.stale
          ? strings.about.ytdlpStale(view.target)
          : strings.about.ytdlpNewer(view.target));
      warn = data.stale || view.lastFailure !== null;
      break;
    case 'running':
      note = strings.about.ytdlpUpdating;
      break;
    case 'updated':
      note = strings.about.ytdlpUpdated;
      break;
    case 'upToDate':
      note = strings.about.ytdlpUpToDate;
      break;
    case 'unknown':
      note = strings.about.ytdlpUnknown;
      break;
  }

  return (
    <section aria-labelledby="about-ytdlp" className={styles.section}>
      <SectionHead id="about-ytdlp" title={strings.about.ytdlp} />
      <div className={cx(styles.card, styles.ytdlp)}>
        <div className={styles.ytdlpText}>
          <span className={styles.ytdlpVersion}>
            {view.kind === 'running'
              ? strings.ytdlp.updatingShort
              : strings.update.ytdlp(data.installed_version)}
          </span>
          <span className={warn ? styles.warn : styles.muted}>{note}</span>
          {offer && busy && <span className={styles.warn}>{strings.ytdlp.jobsActive}</span>}
        </div>
        {view.kind === 'running' && <Spinner size={18} />}
        {offer && (
          <Button
            variant="secondary"
            disabled={busy || start.isPending}
            onClick={() => {
              start.mutate();
            }}
          >
            {strings.common.update}
          </Button>
        )}
      </div>
    </section>
  );
}

/**
 * Armazenamento (#190): o disco do PC e o Google Drive juntos num cartão só. A barra do disco
 * em cima; embaixo, a linha do Drive (leva ao painel `/nuvem`) com a barra do espaço que as
 * músicas ocupam no PC contra o limite. Só consulta o disco com o Sobre aberto.
 */
export function StorageSection() {
  const { data, isError } = useDiskUsage(true);
  const aside = data
    ? strings.about.freeOf(formatBytes(data.free_bytes), formatBytes(data.total_bytes))
    : null;

  return (
    <section aria-labelledby="about-storage" className={styles.section}>
      <SectionHead id="about-storage" title={strings.about.storage} aside={aside} />
      <div className={cx(styles.card, styles.storageCard)}>
        <DiskBlock data={data} isError={isError} />
        <DriveRow />
      </div>
    </section>
  );
}

function DiskBlock({ data, isError }: { data: DiskUsage | undefined; isError: boolean }) {
  const parts = data ? diskParts(data) : [];
  const total = data && data.total_bytes > 0 ? data.total_bytes : 1;
  const label = strings.about.diskLabel(
    parts.map((part) => `${part.name} ${formatBytes(part.bytes)}`).join(', '),
  );
  return (
    <div className={styles.diskBlock}>
      <h3 className={styles.blockTitle}>{strings.about.disk}</h3>
      {isError && <p className={styles.muted}>{strings.disk.unavailable}</p>}
      {data && (
        <>
          <div
            role="img"
            aria-label={label}
            className={cx(styles.diskBar, data.free_bytes > 0 && styles.withFree)}
          >
            {parts.map((part) =>
              part.key === 'free' || part.bytes <= 0 ? null : (
                <span
                  key={part.key}
                  className={cx(styles.diskPart, styles[part.key])}
                  // Largura dinâmica: a fração do disco.
                  style={{ width: `${String((part.bytes / total) * 100)}%` }}
                />
              ),
            )}
          </div>
          <dl className={styles.legend}>
            {parts.map((part) => (
              <div key={part.key} className={styles.legendItem}>
                <dt>
                  <span className={cx(styles.swatch, styles[part.key])} aria-hidden="true" />
                  {part.name}
                </dt>
                <dd>{formatBytes(part.bytes)}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.muted}>
            {strings.disk.retention(data.exports_keep, data.backups_keep)}
          </p>
        </>
      )}
    </div>
  );
}

/** A linha do Google Drive: o estado, o limite de espaço no PC e o caminho para o painel. */
function DriveRow() {
  const { data } = useCloud();
  const entryState = usePanelEntryState(useAddLinkState());
  if (!data) return null;
  const view = cloudView(data);
  const attention = view === 'needs_reauth' || view === 'paused';
  const showLimit = view === 'connected' || view === 'paused' || view === 'needs_reauth';
  return (
    <Link
      to="/nuvem"
      state={entryState}
      className={styles.driveRow}
      aria-label={`${strings.cloud.open}: ${cloudSummary(data)}`}
    >
      <Icon name={view === 'connected' ? 'cloud_done' : 'cloud'} size={22} />
      <span className={styles.cloudText}>
        <span className={styles.cloudProvider}>{strings.cloud.provider}</span>
        <span className={attention ? styles.warn : styles.muted}>{cloudSummary(data)}</span>
        {showLimit && <PcLimitMeter library={data.library} />}
      </span>
      <Icon name="chevron_right" size={22} />
    </Link>
  );
}

function PcLimitMeter({ library }: { library: CloudLibrary }) {
  const { pct, over, caption, ready } = usePcUsage(library);
  return (
    <UsageMeter
      label={strings.cloud.budget.limitHint}
      caption={caption}
      ready={ready}
      pct={pct}
      tone={over ? 'warn' : 'accent'}
    />
  );
}

const THEMES: ThemePreference[] = ['auto', 'light', 'dark'];

/** Aparência: o tema deste aparelho (#69; o painel não tem o seletor). */
export function ThemeSection() {
  const [theme, setTheme] = useThemePreference();
  return (
    <section aria-labelledby="about-theme" className={styles.section}>
      <SectionHead id="about-theme" title={strings.about.appearance} />
      <SegmentedControl<ThemePreference>
        label={strings.update.theme}
        options={THEMES.map((value) => ({ value, label: strings.update.themes[value] }))}
        value={theme}
        onChange={setTheme}
      />
      <p className={styles.muted}>{strings.update.themeHint}</p>
    </section>
  );
}
