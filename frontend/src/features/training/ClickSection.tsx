import type { AudioEngine } from '../../audio/AudioEngine';
import { wrapBeat } from '../../audio/beats';
import { strings } from '../../strings';
import { Collapse } from '../../ui/Collapse';
import { Switch } from '../../ui/Switch';
import styles from './ClickSection.module.css';
import { useClickSettings } from './useClick';
import type { Tempo } from './useTraining';

const t = strings.training.click;

interface ClickSectionProps {
  engine: AudioEngine | null;
  tempo: Tempo;
  /** PC: o volume fica na faixa Clique do mixer (#215); no celular, na Mixagem. */
  desktop: boolean;
}

/**
 * O clique no painel Treino (#214): só liga/desliga e a contagem de 1 compasso. O volume e o
 * mudo ficam na faixa "Clique" (da Mixagem no celular, do mixer no PC); o painel não tem controle de volume. Sem batidas
 * medidas ("não consegui medir"), o clique fica indisponível, com a explicação.
 */
export function ClickSection({ engine, tempo, desktop }: ClickSectionProps) {
  const settings = useClickSettings(engine);
  const available = tempo.hasBeats === true;
  const measuring = tempo.measuring || tempo.measuringBeats;
  // `none` e batidas que a análise não achou: nada para o clique seguir.
  const sub = !available
    ? measuring
      ? t.subMeasuring
      : t.subNone
    : settings.enabled
      ? desktop
        ? t.subOnPc
        : t.subOn
      : t.subOff;
  const on = available && settings.enabled;

  return (
    <div className={styles.section}>
      <div className={styles.row}>
        <span className={styles.text}>
          <span className={styles.title}>
            {t.title}
            {desktop && <kbd className={styles.kbd}>C</kbd>}
          </span>
          <span className={styles.sub}>{sub}</span>
        </span>
        <Switch
          label={t.switchAria}
          checked={on}
          disabled={!available || engine === null}
          onChange={(next) => {
            engine?.setClickEnabled(next);
          }}
        />
      </div>
      <Collapse open={on}>
        <div className={styles.row}>
          <span className={styles.text}>
            <span className={styles.subtitle}>{t.countTitle}</span>
            <span className={styles.sub}>{t.countSub}</span>
          </span>
          <Switch
            label={t.countAria}
            checked={settings.countIn}
            onChange={(next) => {
              engine?.setCountIn(next);
            }}
          />
        </div>
        <BeatOneRow engine={engine} tempo={tempo} />
      </Collapse>
    </div>
  );
}

/**
 * Tempo 1 (#228): a detecção às vezes acerta as batidas e erra qual abre o compasso. `‹` e `›`
 * andam o acento uma batida (circular, 0–3); "Aqui" marca a batida mais próxima de onde a música
 * está como o primeiro tempo. O clique troca na hora; o ajuste fica guardado na música.
 */
function BeatOneRow({ engine, tempo }: { engine: AudioEngine | null; tempo: Tempo }) {
  const offset = tempo.downbeatOffset;
  return (
    <div className={styles.row} role="group" aria-label={t.beatOneGroup}>
      <span className={styles.text}>
        <span className={styles.subtitle}>{t.beatOneTitle}</span>
        <span className={styles.sub}>
          {offset === 0 ? t.beatOneAsDetected : t.beatOneShifted(offset)}
        </span>
      </span>
      <span className={styles.stepper}>
        <button
          type="button"
          className={styles.step}
          aria-label={t.beatOnePrev}
          onClick={() => {
            tempo.saveDownbeat(wrapBeat(offset - 1));
          }}
        >
          ‹
        </button>
        <button
          type="button"
          className={styles.step}
          aria-label={t.beatOneNext}
          onClick={() => {
            tempo.saveDownbeat(wrapBeat(offset + 1));
          }}
        >
          ›
        </button>
        <button
          type="button"
          className={styles.here}
          aria-label={t.beatOneHereAria}
          disabled={engine === null}
          onClick={() => {
            const next = engine?.downbeatOffsetHere();
            if (next != null && next !== offset) tempo.saveDownbeat(next);
          }}
        >
          {t.beatOneHere}
        </button>
      </span>
    </div>
  );
}
