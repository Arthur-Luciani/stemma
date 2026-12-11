import type { ClickMix } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { Fader } from './Fader';
import styles from './ClickLane.module.css';
import { MuteSoloButton } from './MuteSoloButton';

interface ClickLaneProps {
  click: ClickMix;
  onVolume: (value: number) => void;
  onMute: () => void;
  className?: string;
}

/**
 * A faixa fina do Clique na Mixagem do celular (#214, R22): chip, nome, volume e mudo. Sem pan
 * e sem solo: o clique não é um stem e solo e mudo dos stems não o calam. Ela ocupa o lugar da
 * linha "Em loop" no visor (as 4 faixas dos stems não encolhem); toda a altura é área de toque.
 */
export function ClickLane({ click, onVolume, onMute, className }: ClickLaneProps) {
  const name = strings.training.click.lane;
  return (
    <section
      className={cx(styles.lane, click.mute && styles.quiet, className)}
      aria-label={name}
      data-quiet={click.mute || undefined}
    >
      <span className={styles.chip} aria-hidden="true" />
      <h3 className={styles.name}>{name}</h3>
      <div className={styles.fader}>
        <Fader
          size="lane"
          value={click.volume}
          label={strings.training.click.laneVolume}
          color="var(--ink)"
          silent={click.mute}
          onChange={(value) => {
            onVolume(Math.round(value));
          }}
        />
      </div>
      <span className={styles.value}>
        {click.mute ? strings.mixer.mixing.muted : `${String(click.volume)}%`}
      </span>
      <MuteSoloButton kind="mute" size="lane" stem={name} active={click.mute} onToggle={onMute} />
    </section>
  );
}
