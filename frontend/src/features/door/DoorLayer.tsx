import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type AnimationEvent,
  type CSSProperties,
} from 'react';
import { useLocation } from 'react-router';

import { sessionPath } from '../../lib/session';
import { cx } from '../../ui/cx';
import { LedCover } from '../../ui/LedCover';
import { LedPanel } from '../../ui/LedPanel';
import { durationMs } from '../../ui/motion';
import { door, type DoorScene } from './door';
import styles from './Door.module.css';
import target from './DoorTarget.module.css';
import { cropOf, placeOn, stageFor } from './stage';

const LANDING = `.${target.landing ?? ''}`;
const FLYER = `.${styles.flyer ?? ''}`;

/** Folga além da duração antes de fechar à força (cobre a espera pelo pouso). */
const CLOSE_MARGIN_MS = 1000;

/** Quanto o painel espera o ícone do mixer aparecer antes de descer de volta à origem. */
const TARGET_WAIT_MS = 500;

/** Quadros com o ícone do mixer parado no mesmo lugar para a descida partir. */
const STABLE_FRAMES = 3;

/** Fração da porta em que o fundo já cobriu a Biblioteca: aí a música abre por baixo. */
const NAVIGATE_AT = 0.15;

/**
 * A camada da porta (#68), na casca do app. Desenha a cena da `door` por cima de tudo: o painel
 * cresce do ícone da linha, título e artista entram, e o painel pousa no ícone do mixer, que
 * monta e carrega por baixo. Toque ou Esc pulam para o pouso. O React só monta a cena e troca a
 * fase; o movimento é CSS (`Door.module.css`), e o pouso é medido no DOM, sem re-render.
 *
 * A descida é uma animação à parte (`landing`), criada só depois de o ícone do mixer ser medido:
 * o Chrome roda `transform` no compositor com os keyframes congelados no início, e uma animação
 * única, criada antes da medida, pousaria na origem (a linha da Biblioteca).
 */
export function DoorLayer() {
  const scene = useSyncExternalStore(door.subscribe, door.getSnapshot, () => null);
  if (!scene) return null;
  return <Scene key={scene.id} scene={scene} />;
}

function Scene({ scene }: { scene: DoorScene }) {
  const root = useRef<HTMLDivElement>(null);
  const navigated = useRef(false);
  const location = useLocation();
  const { panel } = scene;
  const cols = panel?.cols ?? 1;
  const rows = panel?.rows ?? 1;
  const stage = useMemo(
    () => stageFor(cols, rows, window.innerWidth, window.innerHeight),
    [cols, rows],
  );
  const from = placeOn(stage.panel, scene.from);
  const go = useCallback(() => {
    if (navigated.current) return;
    navigated.current = true;
    scene.go();
  }, [scene]);

  // A descida parte quando o painel terminou de crescer (ou pulou) e o pouso já foi medido.
  const [landing, setLanding] = useState(false);
  const grown = useRef(false);
  const measured = useRef(false);
  const skipping = scene.phase === 'skip';
  const tryLand = useCallback(() => {
    const skipped = door.getSnapshot()?.phase === 'skip';
    if ((grown.current || skipped) && measured.current) setLanding(true);
  }, []);
  // Sem o ícone do mixer à vista (a música não abriu), desce de volta à origem.
  const waitTarget = useCallback(() => {
    window.setTimeout(() => {
      measured.current = true;
      tryLand();
    }, TARGET_WAIT_MS);
  }, [tryLand]);

  // A música abre por baixo quando o fundo já cobriu a tela (ou na hora, ao pular).
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    if (scene.phase === 'skip') {
      go();
      tryLand();
      waitTarget();
      return;
    }
    const timer = window.setTimeout(go, durationMs('--dur-door') * NAVIGATE_AT);
    return () => {
      window.clearTimeout(timer);
    };
  }, [scene.phase, go, tryLand, waitTarget]);

  // Segurança: se o fim da animação não vier (aba em segundo plano), a porta fecha assim mesmo.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const token = scene.phase === 'skip' ? '--dur-skip' : '--dur-door';
    const timer = window.setTimeout(
      () => {
        door.close();
      },
      durationMs(token) + CLOSE_MARGIN_MS,
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [scene.phase]);

  // O ícone do mixer some enquanto a porta está aberta: no fim, quem está nele é o painel.
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.door = '';
    return () => {
      delete html.dataset.door;
    };
  }, []);

  // Pular (toque ou Esc) parte de onde o painel está agora.
  const skip = useCallback(() => {
    const element = root.current?.querySelector<HTMLElement>(FLYER);
    if (element) root.current?.style.setProperty('--cur', getComputedStyle(element).transform);
    door.skip();
  }, []);

  // Esc pula.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        skip();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
    };
  }, [skip]);

  // Back no meio da porta: saiu da tela de origem para outra (antes de abrir) ou da música
  // (depois), a porta fecha e não abre mais nada.
  const [origin] = useState(location.pathname);
  const arrived = location.pathname === sessionPath(scene.session.id);
  const [reached, setReached] = useState(false);
  if (arrived && !reached) setReached(true);
  const leftEarly = reached ? !arrived : !arrived && location.pathname !== origin;
  useEffect(() => {
    if (leftEarly) door.close();
  }, [leftEarly]);

  // O pouso: o ícone do cabeçalho do mixer (ou do esqueleto), medido até a descida partir. Depois
  // dela, mudar as variáveis não mexe mais no painel (os keyframes já foram resolvidos).
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || landing) return;
    let frame = 0;
    let stable = 0;
    let last = '';
    const measure = () => {
      // Só depois de a música abrir por baixo: antes, o ícone ainda não é o dela.
      const icon = navigated.current ? document.querySelector(LANDING) : null;
      if (icon) {
        const rect = icon.getBoundingClientRect();
        const to = placeOn(stage.panel, rect);
        const key = `${String(to.x)}|${String(to.y)}|${String(to.scale)}`;
        element.style.setProperty('--bx', `${String(to.x)}px`);
        element.style.setProperty('--by', `${String(to.y)}px`);
        element.style.setProperty('--bs', String(to.scale));
        stable = key === last ? stable + 1 : 0;
        last = key;
        if (stable >= STABLE_FRAMES && !measured.current) {
          measured.current = true;
          tryLand();
        }
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [stage.panel, landing, tryLand]);

  const onAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.animationName.includes('door-land')) {
      door.close();
    } else if (event.animationName.includes('door-fly')) {
      grown.current = true;
      tryLand();
      waitTarget();
    }
  };

  const vars = {
    '--sx': `${String(stage.panel.left)}px`,
    '--sy': `${String(stage.panel.top)}px`,
    '--sw': `${String(stage.panel.width)}px`,
    '--sh': `${String(stage.panel.height)}px`,
    '--crop': `${String(cropOf(stage.panel))}px`,
    '--tx': `${String(stage.names.left)}px`,
    '--ty': `${String(stage.names.top)}px`,
    '--tw': `${String(stage.names.width)}px`,
    '--ax': `${String(from.x)}px`,
    '--ay': `${String(from.y)}px`,
    '--as': String(from.scale),
    // Sem o ícone do mixer à vista, pousa de volta na origem (e some com o fundo).
    '--bx': `${String(from.x)}px`,
    '--by': `${String(from.y)}px`,
    '--bs': String(from.scale),
  } as CSSProperties;

  return (
    <div
      ref={root}
      className={cx(styles.layer, skipping && styles.skip, landing && styles.landing)}
      style={vars}
      aria-hidden="true"
      data-testid="door"
      onPointerDown={skip}
    >
      <div className={styles.backdrop}>
        <LedPanel panel={panel} cover={scene.session.cover} className={styles.blur} />
        <div className={styles.dots} />
      </div>
      <div className={styles.flyer} onAnimationEnd={onAnimationEnd}>
        <LedPanel panel={panel} cover={scene.session.cover} className={styles.panel} />
        {/* No começo e no fim, o ícone 16×16 igual ao da linha e ao do mixer, no quadrado do
            meio: a porta parte e pousa nele, sem troca de grade nem de cor. */}
        <LedCover cover={scene.session.cover} mode="color" className={styles.icon} />
      </div>
      <div className={styles.names}>
        <p className={styles.title}>{scene.session.title}</p>
        <p className={styles.artist}>{scene.session.artist}</p>
      </div>
    </div>
  );
}
