import { useRef } from 'react';

import type { AudioEngine } from '../../audio/AudioEngine';
import { BEATS_PER_BAR, wrapBeat } from '../../audio/beats';
import { strings } from '../../strings';
import { Collapse } from '../../ui/Collapse';
import { cx } from '../../ui/cx';
import { MetronomeIcon } from '../../ui/MetronomeIcon';
import { Key } from './Key';
import styles from './ClickSection.module.css';
import { useBeatLights } from './useBeatLights';
import { useClickSettings } from './useClick';
import type { Tempo } from './useTraining';

const t = strings.training.click;
const SLOTS = Array.from({ length: BEATS_PER_BAR }, (_, i) => i);

interface ClickSectionProps {
  engine: AudioEngine | null;
  tempo: Tempo;
  /** PC: o volume fica na faixa Clique do mixer (#215); no celular, na Mixagem. */
  desktop: boolean;
}

/**
 * O clique no painel Treino, em teclas (#214, #249): Clique e Contagem de 1 compasso, e, com o
 * clique ligado, o Tempo 1 (#228) em quatro teclas que **acendem com as batidas**. O volume e o
 * mudo ficam na faixa "Clique" (Mixagem no celular, mixer no PC). Sem batidas medidas, o clique
 * fica indisponível, com a explicação embaixo (fora da tecla apagada, que ela não a dimensione).
 */
export function ClickSection({ engine, tempo, desktop }: ClickSectionProps) {
  const settings = useClickSettings(engine);
  const available = tempo.hasBeats === true;
  const measuring = tempo.measuring || tempo.measuringBeats;
  const on = available && settings.enabled;
  const sub = on ? (desktop ? t.subOnPc : t.subOn) : t.subOff;

  return (
    <div className={cx(styles.section, desktop && styles.pc)}>
      <div className={styles.row}>
        <Key
          className={cx(styles.click, on && styles.clickOn)}
          active={on}
          disabled={!available || engine === null}
          aria-label={desktop ? t.ariaPc : t.aria}
          onClick={() => {
            engine?.setClickEnabled(!settings.enabled);
          }}
        >
          <MetronomeIcon size={24} className={styles.icon} />
          <span className={styles.text}>
            <span className={styles.big}>
              {t.title}
              {desktop && (
                <kbd className={styles.chip} aria-hidden="true">
                  C
                </kbd>
              )}
            </span>
            <span className={styles.sub}>{sub}</span>
          </span>
        </Key>
        <Key
          className={styles.count}
          active={on && settings.countIn}
          disabled={!on}
          aria-label={t.countAria}
          onClick={() => {
            engine?.setCountIn(!settings.countIn);
          }}
        >
          <span className={styles.big}>{t.countTitle}</span>
          <span className={styles.sub}>{on && settings.countIn ? t.countOn : t.countOff}</span>
        </Key>
      </div>
      {!available && <p className={styles.note}>{measuring ? t.subMeasuring : t.subNone}</p>}
      <Collapse open={on}>
        <BeatOne engine={engine} tempo={tempo} desktop={desktop} />
      </Collapse>
    </div>
  );
}

/**
 * Tempo 1 (#228): a detecção às vezes acerta as batidas e erra qual abre o compasso. As quatro
 * teclas acendem com as batidas (uma por vez, na hora; apagam em `--dur-fade`); a que abre o
 * compasso tem a borda laranja e o número 1. Tocar numa tecla faz dela o Tempo 1: o clique troca
 * de acento na hora e o ajuste fica guardado na música.
 */
function BeatOne({
  engine,
  tempo,
  desktop,
}: {
  engine: AudioEngine | null;
  tempo: Tempo;
  desktop: boolean;
}) {
  const offset = tempo.downbeatOffset;
  const group = useRef<HTMLDivElement>(null);
  useBeatLights(engine, group, styles.cur ?? '', true);

  return (
    <div className={styles.t1}>
      <div className={styles.t1Head}>
        <h3 className={styles.t1Title}>{t.beatOneTitle}</h3>
        <span className={styles.t1Sub}>
          {offset === 0 ? t.beatOneAsDetected : t.beatOneShifted(offset)}
        </span>
      </div>
      <div ref={group} className={styles.beats} role="group" aria-label={t.beatOneGroup}>
        {SLOTS.map((slot) => {
          // A tecla `slot` é a batida `slot` da fase medida; o número conta a partir do Tempo 1.
          const number = wrapBeat(slot - offset) + 1;
          const one = slot === offset;
          return (
            <Key
              key={slot}
              className={cx(styles.beat, one && styles.one, desktop && styles.beatPc)}
              aria-label={one ? t.beatKeyOne(number) : t.beatKey(number, desktop)}
              onClick={() => {
                if (!one) tempo.saveDownbeat(slot);
              }}
            >
              {number}
            </Key>
          );
        })}
      </div>
      <p className={styles.hint}>{desktop ? t.beatOneHintPc : t.beatOneHint}</p>
    </div>
  );
}
