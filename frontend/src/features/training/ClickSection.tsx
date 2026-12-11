import type { AudioEngine } from '../../audio/AudioEngine';
import { strings } from '../../strings';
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
      {on && (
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
      )}
    </div>
  );
}
