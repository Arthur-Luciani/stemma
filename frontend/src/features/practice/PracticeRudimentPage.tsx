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
import { midiNeedsAction, midiShortStatus } from './midiText';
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
  outputChanged,
  outputProfiles,
  readPracticeSettings,
  sameDuration,
  setAudioOutput,
  updatePracticeSettings,
  usePracticeSettings,
  type Duration,
} from './settings';
import { SettingsSheet } from './SettingsSheet';
import { TempoControl, type VisorFocus } from './TempoControl';
import { useAttempt } from './useAttempt';
import type { AttemptEnd } from '../../practice/AttemptEngine';
import { useMic } from './useMic';
import { useMidi } from './useMidi';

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
  if (!end.attempt) return tp.tooShort;
  if (end.attempt.hits.length === 0) return tp.nothingMeasured;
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
    // O atraso de saída desta tentativa: se mudou desde a calibração, a entrada avisa.
    if (end.attempt?.outputMs !== undefined) {
      updatePracticeSettings({ lastOutputMs: end.attempt.outputMs });
    }
    // A saída do som detectada na contagem passa a ser a de agora (com a calibração dela).
    if (
      end.attempt?.input === 'midi' &&
      end.attempt.output !== readPracticeSettings().audioOutput
    ) {
      setAudioOutput(end.attempt.output);
    }
    // Sem batida nenhuma (a bateria não estava conectada), nada é medido nem guardado.
    if (end.attempt && end.attempt.hits.length > 0) {
      save.mutate(end.attempt, {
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
  const midi = useMidi(port === 'midi');
  const mic = useMic(port === 'microphone');
  const micCalibrated = settings.mic !== undefined;
  // Por que a entrada não mede agora (sem bateria, sem microfone, sem calibrar), ou `null`.
  const inputOff = port === 'midi' ? midiShortStatus(midi) : micShortStatus(mic, micCalibrated);
  const inputAlert = port === 'midi' ? midiNeedsAction(midi) : micNeedsAction(mic, micCalibrated);
  // O som trocou de saída desde a calibração (alto-falante ↔ Bluetooth): o atraso não vale mais.
  const outputMoved = port === 'midi' && inputOff === null && outputChanged(settings, 'midi');
  const liveOff = port === 'midi' ? strings.practice.midi.liveOff : strings.practice.mic.liveOff;
  const portName =
    port === 'midi' && midi.kind === 'connected'
      ? strings.practice.midi.nameWith(midi.name)
      : strings.practice.ports[port].name;
  const live = attempt.phase !== 'idle';
  const counting = attempt.phase === 'counting';
  const play = () => {
    attempt.start({
      rudiment,
      bpm,
      bars,
      input: port,
      click: settings.click,
      // A saída do som fica nos Ajustes da bateria: vale para a entrada MIDI, que detecta a
      // saída na contagem pelo atraso declarado em cada calibração.
      audioOutput: port === 'midi' ? settings.audioOutput : 'speaker',
      ...(port === 'midi' ? { outputProfiles: outputProfiles(settings) } : {}),
    });
  };
  const toggleClick = () => {
    updatePracticeSettings({ click: !settings.click });
    attempt.setClick(!settings.click);
  };
  const ended = attempt.end;
  const endNote = ended ? endText(ended, save) : null;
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
              <CountStrip engine={attempt.engine} />
            ) : (
              <PlayStrip engine={attempt.engine} bars={bars} />
            )
          }
        />
        <SequenceSheet
          rudiment={rudiment}
          bars={bars}
          rows={rows}
          engine={live ? attempt.engine : undefined}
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
                ? liveOff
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
            {outputMoved ? (
              <span className={cx(styles.inputSub, styles.inputAlert)}>
                {strings.practice.midi.outputChangedShort}
              </span>
            ) : inputOff === null ? (
              <span className={styles.inputSub}>
                {measuresSummary(MEASURES[port])} · {t.countIn}
                {port === 'midi' && ` · ${strings.practice.midi.outputLine[settings.audioOutput]}`}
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
          aria-label={t.clickLabel}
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
        mic={mic}
        bpm={bpm}
        duration={duration}
        defaultDuration={settings.duration}
        onDuration={setOnce}
        onResetDuration={() => {
          setOnce(null);
        }}
        onSaveDuration={saveDefault}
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
