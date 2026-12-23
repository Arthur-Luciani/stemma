import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';

import { isApiError } from '../../api/client';
import type { Rudiment } from '../../api/types';
import { useGoBack } from '../../app/useGoBack';
import { useUrlParam } from '../../app/useUrlParam';
import { MEASURES } from '../../practice/ports/measures';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { cx } from '../../ui/cx';
import { ErrorState } from '../../ui/EmptyState';
import { Frame } from '../../ui/Frame';
import { MetronomeIcon } from '../../ui/MetronomeIcon';
import { SkeletonList } from '../../ui/Skeleton';
import { FamilyEmblem } from './FamilyEmblem';
import { useFitRows, useRudiments, useSaveAttempt } from './hooks';
import { CountStrip, PlayStrip } from './LiveStrip';
import { measuresSummary } from './measures';
import { micNeedsAction, micShortStatus } from './micText';
import { drumStatus } from './midiText';
import { takePendingBpm } from './pendingBpm';
import { PortIcon } from './PortIcon';
import { historyUrl, type HistoryState } from './links';
import type { ResultState } from './PracticeResultPage';
import styles from './PracticeRudimentPage.module.css';
import { progressOf, type RudimentProgress } from './progress';
import { clampBpm, startText } from './rudiment';
import { SEQUENCE_GAP, SEQUENCE_ROW, SequenceSheet } from './SequenceSheet';
import {
  barsFor,
  durationText,
  forgetCalibration,
  sameDuration,
  updatePracticeSettings,
  usePracticeSettings,
  type Duration,
} from './settings';
import { SettingsSheet } from './SettingsSheet';
import { TempoControl, type VisorFocus } from './TempoControl';
import { useAttempt } from './useAttempt';
import type { AttemptEnd } from '../../practice/AttemptRunner';
import { useMic } from './useMic';
import { useDrumSetup, useMidi } from './useMidi';

const t = strings.practice.rudiment;
const tp = strings.practice.playing;

/** Os Ajustes são uma gaveta com URL (`?ajustes=1`): o back do Android fecha. */
export const SETTINGS_PARAM = 'ajustes';
/** O andamento escolhido fica na URL (`?bpm=84`): o Continuar abre direto no BPM dele. */
export const BPM_PARAM = 'bpm';

/** Até 3 linhas da sequência; numa tela mais baixa, as que couberem sem rolar. */
const MAX_ROWS = 3;

/**
 * A linha do fim, enquanto a tentativa vai ao PC ou quando não há resultado para mostrar (curta,
 * sem batida, erro ao guardar). Guardada, a tela de resultado abre (#296).
 */
function endText(end: AttemptEnd, save: ReturnType<typeof useSaveAttempt>): string | null {
  if (!end.raw) return tp.tooShort;
  if (end.raw.hits.length === 0) return tp.nothingMeasured;
  if (save.isError) return isApiError(save.error) ? save.error.message : tp.saveFailed;
  if (save.isSuccess) return null;
  return tp.saving;
}

function statusText(p: RudimentProgress | undefined): string {
  if (!p || p.attempts === 0) return t.statusNever;
  return p.cleanBpm === null ? t.statusNoClean : t.statusClean(p.cleanBpm);
}

/** O cabeçalho do rudimento: o emblema da família, o nome e a família · nº · limpo. */
export function RudimentHead({
  rudiment,
  progress,
}: {
  rudiment: Rudiment;
  progress?: RudimentProgress;
}) {
  return (
    <div className={styles.head}>
      <FamilyEmblem
        family={rudiment.family}
        n={rudiment.n}
        played={(progress?.attempts ?? 0) > 0}
      />
      <span className={styles.headText}>
        <h1 className={styles.name}>{rudiment.name}</h1>
        <span className={styles.meta}>
          {t.meta(strings.practice.filterNames[rudiment.family], rudiment.n, statusText(progress))}
        </span>
      </span>
    </div>
  );
}

function PracticeScreen({
  rudiment,
  progress,
}: {
  rudiment: Rudiment;
  progress?: RudimentProgress;
}) {
  const goBack = useGoBack('/pratica');
  const settings = usePracticeSettings();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [settingsOpen, openSettings, closeSettings] = useUrlParam(SETTINGS_PARAM);
  const cleanBpm = progress?.cleanBpm ?? null;
  const urlBpm = Number(params.get(BPM_PARAM));
  const bpm = Number.isFinite(urlBpm) && urlBpm > 0 ? clampBpm(urlBpm) : (cleanBpm ?? 60);
  const [focus, setFocus] = useState<VisorFocus>('tempo');
  // A duração "só nesta" vale até trocar de rudimento (a tela é montada de novo por rudimento).
  const [once, setOnce] = useState<Duration | null>(null);
  const duration = once ?? settings.duration;
  const onceDiffers = once !== null && !sameDuration(once, settings.duration);
  const bars = barsFor(duration, bpm);

  const root = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const rows = useFitRows(root, spacer, SEQUENCE_ROW + SEQUENCE_GAP, MAX_ROWS);

  const navigate = useNavigate();
  const save = useSaveAttempt();
  const attempt = useAttempt(undefined, (end) => {
    // Sem batida nenhuma, nada é medido nem guardado.
    const { raw } = end;
    if (raw && raw.hits.length > 0) {
      save.mutate(raw, {
        // O PC não aceita mais a calibração citada: a tela passa a pedir outra.
        onError: (error) => {
          const refused =
            isApiError(error, 'practice_calibration_unknown') ||
            isApiError(error, 'practice_calibration_mismatch');
          if (refused && raw.calibration_id) forgetCalibration(raw.calibration_id);
        },
        // Guardada, abre o resultado por cima da tela de praticar: o back volta para cá.
        onSuccess: (a) => {
          void navigate(`/pratica/${String(rudiment.n)}/tentativas/${a.id}`, {
            state: { from: 'practice' } satisfies ResultState,
          });
        },
      });
    } else save.reset();
  });
  const setBpm = (next: number) => {
    attempt.clearEnd();
    const search = new URLSearchParams(params);
    search.set(BPM_PARAM, String(next));
    setParams(search, { replace: true, state: location.state as unknown });
  };
  // Voltando do resultado com "Subir para 86", o andamento pedido entra no lugar do da URL.
  const setBpmRef = useRef(setBpm);
  useEffect(() => {
    setBpmRef.current = setBpm;
  });
  useEffect(() => {
    const pending = takePendingBpm(rudiment.n);
    if (pending !== null) setBpmRef.current(clampBpm(pending));
  }, [rudiment.n]);
  const port = settings.input;
  const midi = useMidi();
  const setup = useDrumSetup();
  const drum = drumStatus(midi, setup, settings.drums);
  const mic = useMic(port === 'microphone');
  const micCalibrated = settings.mic !== undefined;
  // Por que a entrada não mede agora (sem bateria, sem microfone, sem calibrar), ou `null`.
  const inputOff =
    port === 'midi'
      ? drum.kind === 'ready'
        ? null
        : drum.short
      : micShortStatus(mic, micCalibrated);
  // Esperar a conexão ou o preparo não pede nada da pessoa.
  const inputAlert =
    port === 'midi'
      ? drum.kind !== 'connecting' && drum.kind !== 'preparing'
      : micNeedsAction(mic, micCalibrated);
  const portName =
    port === 'midi' && midi.kind === 'connected'
      ? strings.practice.midi.nameWith(midi.name)
      : strings.practice.ports[port].name;
  const live = attempt.phase !== 'idle';
  // Esperando a sequência do PC, a tela já é a da contagem, com o Cancelar.
  const counting = attempt.phase === 'preparing' || attempt.phase === 'counting';
  const play = () => {
    const request = { rudiment, bpm, bars, click: settings.click };
    // Com a bateria, quem toca é ela; com o pad, o alto-falante do celular.
    if (port === 'microphone') {
      attempt.start({
        ...request,
        output: 'speaker',
        calibrationId: settings.mic?.calibration.id,
      });
      return;
    }
    if (drum.kind !== 'ready') attempt.refuse(drum.reason);
    else {
      attempt.start({
        ...request,
        output: 'drum_midi',
        profile: drum.profile,
        calibrationId: drum.calibration.id,
      });
    }
  };
  const toggleClick = () => {
    updatePracticeSettings({ click: !settings.click });
    attempt.setClick(!settings.click);
  };
  const ended = attempt.end;
  const endNote = attempt.error ?? (ended ? endText(ended, save) : null);
  const saveDefault = () => {
    updatePracticeSettings({ duration });
    setOnce(null);
  };

  return (
    <div ref={root} className={styles.page}>
      <div className={styles.top}>
        {live ? (
          <span className={cx(styles.liveTitle, counting && styles.liveCount)}>
            <span className={styles.liveDot} aria-hidden="true" />
            {counting ? tp.countingTitle : tp.playingTitle}
          </span>
        ) : (
          <>
            <Button variant="ghost" icon="chevron_left" iconOnly label={t.back} onClick={goBack} />
            <Link
              to={historyUrl(rudiment.n)}
              state={{ from: 'practice' } satisfies HistoryState}
              className={styles.historyLink}
            >
              {strings.practice.history.link}
            </Link>
          </>
        )}
      </div>
      <Frame className={styles.card}>
        <RudimentHead rudiment={rudiment} progress={progress} />
        <TempoControl
          focus={focus}
          onFocus={setFocus}
          bpm={bpm}
          onBpm={setBpm}
          cleanBpm={cleanBpm}
          duration={duration}
          onDuration={setOnce}
          defaultDuration={settings.duration}
          live={
            !live ? undefined : counting ? (
              <CountStrip runner={attempt.runner} />
            ) : (
              <PlayStrip runner={attempt.runner} bars={bars} />
            )
          }
        />
        <SequenceSheet
          rudiment={rudiment}
          bars={bars}
          rows={rows}
          runner={live ? attempt.runner : undefined}
        />
      </Frame>
      {counting && <p className={styles.note}>{startText(rudiment)}</p>}
      {!live && endNote && (
        <p className={styles.note} role="status">
          {endNote}
        </p>
      )}
      {!live && !endNote && onceDiffers && (
        <div className={styles.once}>
          <span className={styles.onceText}>{t.onceNote(durationText(settings.duration))}</span>
          <span className={styles.onceActions}>
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                setOnce(null);
              }}
            >
              {t.onceBack}
            </button>
            <button type="button" className={styles.link} onClick={saveDefault}>
              {t.onceSave}
            </button>
          </span>
        </div>
      )}
      <div ref={spacer} className={styles.spacer} />
      {live ? (
        <div className={cx(styles.input, styles.inputLive)}>
          <PortIcon port={port} />
          <span className={styles.inputText}>
            <span className={styles.inputName}>{portName}</span>
            <span className={cx(styles.inputSub, inputOff !== null && styles.inputAlert)}>
              {inputOff !== null
                ? port === 'midi'
                  ? inputOff
                  : strings.practice.mic.liveOff
                : attempt.phase === 'finishing'
                  ? tp.finishing
                  : tp.listening}
            </span>
          </span>
        </div>
      ) : (
        <button
          type="button"
          className={styles.input}
          aria-haspopup="dialog"
          onClick={() => {
            openSettings('1');
          }}
        >
          <PortIcon port={port} />
          <span className={styles.inputText}>
            <span className={styles.inputName}>{portName}</span>
            {inputOff === null ? (
              <span className={styles.inputSub}>
                {measuresSummary(MEASURES[port])} · {t.countIn}
              </span>
            ) : (
              <span className={cx(styles.inputSub, inputAlert && styles.inputAlert)}>
                {inputOff}
              </span>
            )}
          </span>
          <span className={styles.inputLink}>{t.settings}</span>
        </button>
      )}
      <div className={styles.transport}>
        <button
          type="button"
          className={styles.click}
          aria-pressed={settings.click}
          onClick={toggleClick}
        >
          <MetronomeIcon size={26} />
          <span>{t.click}</span>
        </button>
        {counting ? (
          <button type="button" className={cx(styles.play, styles.cancel)} onClick={attempt.stop}>
            {tp.cancel}
          </button>
        ) : live ? (
          <button
            type="button"
            className={styles.play}
            disabled={attempt.phase === 'finishing'}
            onClick={attempt.stop}
          >
            <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" focusable="false">
              <rect x="1" y="1" width="24" height="24" />
            </svg>
            <span>{tp.stop}</span>
          </button>
        ) : (
          <button type="button" className={styles.play} onClick={play}>
            <svg width="26" height="30" viewBox="0 0 30 34" aria-hidden="true" focusable="false">
              <path d="M3 1L29 17L3 33Z" />
            </svg>
            <span>{t.play}</span>
          </button>
        )}
      </div>
      <SettingsSheet
        open={settingsOpen !== null}
        onClose={closeSettings}
        input={port}
        onInput={(input) => {
          updatePracticeSettings({ input });
        }}
        midi={midi}
        setup={setup}
        mic={mic}
      />
    </div>
  );
}

/** Praticar um rudimento (`/pratica/:n`, #292): andamento, sequência, entrada e transporte. */
export function PracticeRudimentPage() {
  const { n } = useParams();
  const query = useRudiments();
  const goBack = useGoBack('/pratica');
  const rudiment = query.data?.find((r) => String(r.n) === n);

  if (query.isPending) {
    return (
      <div className={styles.page}>
        <SkeletonList rows={3} thumb={false} label={strings.practice.loading} />
      </div>
    );
  }
  if (!rudiment) {
    return (
      <div className={styles.page}>
        <div className={styles.top}>
          <Button variant="ghost" icon="chevron_left" iconOnly label={t.back} onClick={goBack} />
        </div>
        <ErrorState
          title={query.isError ? strings.practice.loadError : t.notFound}
          action={
            query.isError ? (
              <Button
                onClick={() => {
                  void query.refetch();
                }}
              >
                {strings.common.retry}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }
  return (
    <PracticeScreen key={rudiment.n} rudiment={rudiment} progress={progressOf(rudiment.progress)} />
  );
}
