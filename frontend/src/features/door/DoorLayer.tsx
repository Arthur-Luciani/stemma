import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { useLocation } from 'react-router';

import { getCoverPanel } from '../../api/endpoints';
import { queryKeys } from '../../app/queryKeys';
import { sessionPath } from '../../lib/session';
import { cx } from '../../ui/cx';
import { LedPanel } from '../../ui/LedPanel';
import { durationMs } from '../../ui/motion';
import { door, type DoorScene } from './door';
import styles from './Door.module.css';
import target from './DoorTarget.module.css';
import { placeOn, stageFor } from './stage';

const LANDING = `.${target.landing ?? ''}`;
const PANEL = `.${styles.panel ?? ''}`;

/** Folga além da duração antes de fechar à força. */
const CLOSE_MARGIN_MS = 400;

/** Fração da porta em que o fundo já cobriu a Biblioteca: aí a música abre por baixo. */
const NAVIGATE_AT = 0.15;

/**
 * A camada da porta (#68), na casca do app. Desenha a cena da `door` por cima de tudo: o painel
 * cresce do ícone da linha, título e artista entram, e o painel pousa no ícone do mixer, que
 * monta e carrega por baixo. Toque ou Esc pulam para o pouso. O React só monta a cena e troca a
 * fase; o movimento é CSS (`Door.module.css`), e o pouso é medido no DOM, sem re-render.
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
  const panel = useQuery({
    queryKey: queryKeys.coverPanel(scene.session.id, scene.session.cover),
    queryFn: ({ signal }) => getCoverPanel(scene.session.id, signal),
    staleTime: Infinity,
    enabled: scene.session.cover !== null,
    retry: false,
  }).data;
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

  // A música abre por baixo quando o fundo já cobriu a tela (ou na hora, ao pular).
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    if (scene.phase === 'skip') {
      go();
      return;
    }
    const timer = window.setTimeout(go, durationMs('--dur-door') * NAVIGATE_AT);
    return () => {
      window.clearTimeout(timer);
    };
  }, [scene.phase, go]);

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

  // Pular (toque ou Esc) parte de onde o painel está agora.
  const skip = useCallback(() => {
    const element = root.current?.querySelector<HTMLElement>(PANEL);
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

  // O pouso: o ícone do cabeçalho do mixer (ou do esqueleto), medido quando aparece.
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    let frame = 0;
    let stable = 0;
    let last = '';
    const measure = () => {
      const icon = document.querySelector(LANDING);
      if (icon) {
        const rect = icon.getBoundingClientRect();
        const to = placeOn(stage.panel, rect);
        const key = `${String(to.x)}|${String(to.y)}|${String(to.scale)}`;
        element.style.setProperty('--bx', `${String(to.x)}px`);
        element.style.setProperty('--by', `${String(to.y)}px`);
        element.style.setProperty('--bs', String(to.scale));
        stable = key === last ? stable + 1 : 0;
        last = key;
        // Só para depois de a música abrir por baixo: antes, o ícone ainda não é o dela.
        if (stable > 10 && navigated.current) return;
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [stage.panel]);

  const vars = {
    '--sx': `${String(stage.panel.left)}px`,
    '--sy': `${String(stage.panel.top)}px`,
    '--sw': `${String(stage.panel.width)}px`,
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
      className={cx(styles.layer, scene.phase === 'skip' && styles.skip)}
      style={vars}
      aria-hidden="true"
      data-testid="door"
      onPointerDown={skip}
    >
      <div className={styles.backdrop}>
        <LedPanel panel={panel} cover={scene.session.cover} className={styles.blur} />
        <div className={styles.dots} />
      </div>
      <LedPanel
        panel={panel}
        cover={scene.session.cover}
        className={styles.panel}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) door.close();
        }}
      />
      <div className={styles.names}>
        <p className={styles.title}>{scene.session.title}</p>
        <p className={styles.artist}>{scene.session.artist}</p>
      </div>
    </div>
  );
}
