import { useCallback, useMemo, useRef, useState, type ComponentType, type RefObject } from 'react';
import { useSearchParams } from 'react-router';

import type { Session } from '../../api/types';
import { STEMS } from '../../audio/stems';
import { inertProps } from '../../ui/inert';
import { LedFrame } from '../../ui/LedCover';
import { PANEL_GRID } from '../../ui/ledGrid';
import { LedWave } from '../../ui/LedWave';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { usePeaks } from '../mixer/hooks';
import { MixerScreen } from '../mixer/MixerScreen';
import { stemPeaksMap } from '../mixer/waveBrightness';
import { useCopyCover, useOpenMixer } from './openMixer';
import styles from './OpenMixer.module.css';
import { SessionCover } from './SessionCover';
import type { TrackScreenProps } from './TrackScreen';

type Stage = 'track' | 'passing' | 'mixer';

/** O parâmetro da vista do mixer (`MixerScreen`): Mixagem, Trechos, Presets. */
const VIEW_PARAM = 'view';

/**
 * A música vista ao vivo, da fila até a pronta (ADR 0026), e a passagem para o mixer (#129 PR 4).
 * O acompanhamento e o mixer são irmãos com lugar fixo: o acompanhamento nunca remonta (nem ao
 * ficar pronta, nem no toque em "Abrir mixer"). No toque, o mixer monta por baixo, escondido; com
 * ele pronto, a passagem (`openMixer.ts`) leva a capa e a fita até ele e, ao pousar, o
 * acompanhamento sai. "Abrir mixer" abre sempre o mixer principal, nunca a Mixagem.
 */
export function TrackToMixer({
  session,
  Track,
}: {
  session: Session;
  Track: ComponentType<TrackScreenProps>;
}) {
  const [stage, setStage] = useState<Stage>('track');
  const root = useRef<HTMLDivElement>(null);
  const desktop = useIsDesktop();
  const [params, setParams] = useSearchParams();
  const ready = session.state === 'ready';
  // Reprocessada (ex.: em outro aparelho) com o mixer aberto: volta ao acompanhamento.
  if (!ready && stage !== 'track') setStage('track');

  const onLand = useCallback(() => {
    setStage('mixer');
  }, []);
  useOpenMixer({ active: stage === 'passing', root, desktop, onLand });

  const open = () => {
    // Sem empilhar: o back do Android continua voltando para a Biblioteca.
    if (params.has(VIEW_PARAM))
      setParams(
        (next) => {
          next.delete(VIEW_PARAM);
          return next;
        },
        { replace: true },
      );
    setStage('passing');
  };

  return (
    <div ref={root} className={styles.root} data-stage={stage}>
      {stage !== 'track' && (
        <div className={styles.mixer} data-open-mixer="mixer">
          <MixerScreen session={session} fallback={null} />
        </div>
      )}
      {stage !== 'mixer' && (
        <div className={styles.track} data-open-mixer="track" {...inertProps(stage === 'passing')}>
          <Track
            session={session}
            opening={stage === 'passing'}
            onOpenMixer={ready ? open : undefined}
          />
        </div>
      )}
      {stage === 'passing' && <PassageLayer root={root} session={session} desktop={desktop} />}
    </div>
  );
}

/**
 * O que viaja por cima das duas telas: a capa (até o ícone do mixer) e a fita (até a onda do
 * visor; no PC, as 4 camadas dela, cada uma até a sua faixa). Só aparece com `data-run` ligado.
 * A capa parte do painel de 48×48 (o quadro que o acompanhamento mostra) e, já pequena, o ícone
 * de 16×16 sobe por cima e pousa no do mixer (a mesma troca de grade da porta, #146).
 */
function PassageLayer({
  root,
  session,
  desktop,
}: {
  root: RefObject<HTMLElement | null>;
  session: Session;
  desktop: boolean;
}) {
  const copyCover = useCopyCover(root);
  const { vocals, drums, bass, other } = usePeaks(session.id);
  const peaks = useMemo(
    () => stemPeaksMap({ vocals, drums, bass, other }),
    [vocals, drums, bass, other],
  );
  return (
    <div className={styles.layer} aria-hidden="true">
      <span className={styles.cover}>
        <LedFrame
          large
          grid={PANEL_GRID}
          canvasRef={copyCover}
          data={{ 'data-passage-cover': 'panel', 'data-grid': PANEL_GRID }}
        />
        <SessionCover session={session} className={styles.icon} />
      </span>
      {desktop ? (
        <>
          <span className={styles.tapeBack} />
          {STEMS.map((stem) => (
            <span key={stem} className={styles.lane} data-stem={stem}>
              <LedWave mode="stack" only={stem} transparent peaks={peaks} rows={12} cell={7} />
            </span>
          ))}
        </>
      ) : (
        <span className={styles.tape}>
          <LedWave mode="stack" peaks={peaks} rows={9} cell={6} />
        </span>
      )}
    </div>
  );
}
