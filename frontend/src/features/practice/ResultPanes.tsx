import { useEffect, useRef, type ReactNode } from 'react';

import type { AttemptResult, HistoryTrends, PracticeAttempt, Rudiment } from '../../api/types';
import { strings } from '../../strings';
import { cx } from '../../ui/cx';
import { AnalysisSheet, ForceBar, SpreadLine, type CellLook } from './AnalysisSheet';
import { useElementWidth } from './hooks';
import {
  absMs,
  barCount,
  barPage,
  barProblems,
  cyclePage,
  cyclePages,
  driftAnswer,
  dynamicsAnswer,
  handsEscapeAnswer,
  handsSideAnswer,
  lateNote,
  notesAnswer,
  pageLabel,
  quarterLabel,
  roundPct,
  sheetLayout,
  signed,
  tempoAnswer,
  wrongForce,
  type Answer,
} from './result';
import { trendNotesAnswer, trendNotesText } from './training';
import styles from './ResultPanes.module.css';

const t = strings.practice.result;

/** Borda e respiro da folha (3 + 4 px de cada lado): o que sobra é a largura das casas. */
const SHEET_INSET = 14;
/** A régua vai de −40 a +40 ms. */
const RULER_MS = 40;

/** O selo de resposta de cada aba: quadradinho cheio (certo) ou vazio (errou), ou "não medido". */
export function AnswerBadge({ answer }: { answer: Answer }) {
  if (answer.notMeasured) return <span className={styles.nm}>{answer.text}</span>;
  return (
    <span className={cx(styles.answer, answer.ok ? styles.ok : styles.bad)}>
      <span className={styles.answerBox} aria-hidden="true" />
      {answer.text}
    </span>
  );
}

export function QHead({ question, answer }: { question: string; answer: Answer }) {
  return (
    <div className={styles.qhead}>
      <h2 className={styles.question}>{question}</h2>
      <AnswerBadge answer={answer} />
    </div>
  );
}

function Caption({ text, right }: { text: ReactNode; right?: ReactNode }) {
  return (
    <div className={styles.caption}>
      <span className={styles.captionText}>{text}</span>
      {right}
    </div>
  );
}

/** Os botões de página da folha (c. 1, c. 2 ou t. 1–2, t. 3–4). */
function PageChips({
  pages,
  page,
  label,
  onPage,
}: {
  pages: number;
  page: number;
  label: (i: number) => string;
  onPage: (i: number) => void;
}) {
  if (pages < 2) return null;
  return (
    <span className={styles.chips}>
      {Array.from({ length: pages }, (_, i) => (
        <button
          key={i}
          type="button"
          className={styles.chip}
          aria-pressed={i === page}
          aria-label={t.pageLabel(label(i))}
          onClick={() => {
            onPage(i);
          }}
        >
          {label(i)}
        </button>
      ))}
    </span>
  );
}

const X = (v: number) => Math.max(2, Math.min(98, 50 + (v / RULER_MS) * 48));

/** A régua: o clique no meio, a faixa no tempo hachurada, a média em laranja e o quanto variou. */
function Ruler({
  mean,
  spread,
  band,
  big = false,
}: {
  mean: number | null;
  spread?: number | null;
  band: number;
  big?: boolean;
}) {
  const m = mean ?? 0;
  return (
    <span className={cx(styles.ruler, big && styles.rulerBig)}>
      <span
        className={styles.band}
        style={{ left: `${String(X(-band))}%`, right: `${String(100 - X(band))}%` }}
      />
      <span className={styles.center} />
      {spread != null && (
        <span
          className={styles.spreadBar}
          style={{
            left: `${String(X(m - spread))}%`,
            width: `${String(X(m + spread) - X(m - spread))}%`,
          }}
        />
      )}
      {mean !== null && <span className={styles.mean} style={{ left: `${String(X(m))}%` }} />}
    </span>
  );
}

/** Tempo: "Ficou no clique?" — a média, a firmeza, a régua e o começo contra o fim. */
export function TempoPane({ attempt }: { attempt: PracticeAttempt }) {
  const r = attempt.result;
  const f = r.fatos.tempo;
  const tt = r.tentativa;
  const band = tt.criterio_ms;
  const firm = t.tempo.firmness[f.firmeza];
  // Som pelo Bluetooth (adendo de 19/12 da ADR 0039): o tempo foi medido em volta do atraso
  // calculado pelas batidas; no lugar do "Em média", o atraso do som e quanto ele andou.
  const som = r.som?.saida === 'bluetooth' ? r.som : null;
  // As batidas foram encaixadas pelos acentos numa nota vizinha (o atraso passou de meia casa).
  const casas = r.som?.casas ?? 0;
  const side = som ? t.tempo.bluetoothRegular : t.tempo.side[f.lado];
  return (
    <>
      <QHead question={t.tempo.question} answer={tempoAnswer(r)} />
      <div className={styles.twoCols}>
        {som ? (
          <span className={styles.colStat}>
            <span className={styles.statLabel}>{t.tempo.bluetooth}</span>
            <span className={styles.statBig}>
              {som.atraso_ms != null
                ? t.tempo.bluetoothDelay(Math.round(som.atraso_ms))
                : t.tempo.bluetoothRegular}
            </span>
            <span className={styles.statSub}>
              {som.atraso_min_ms != null && som.atraso_max_ms != null
                ? t.tempo.bluetoothRange(
                    Math.round(som.atraso_min_ms),
                    Math.round(som.atraso_max_ms),
                  )
                : t.tempo.bluetoothRegular}
            </span>
          </span>
        ) : (
          <span className={styles.colStat}>
            <span className={styles.statLabel}>{t.tempo.average}</span>
            <span className={cx(styles.statBig, f.lado !== 'on_click' && styles.badText)}>
              {side}
            </span>
            <span className={cx(styles.statSub, casas !== 0 && styles.badText)}>
              {casas !== 0
                ? t.tempo.shifted(casas)
                : t.ms(f.lado === 'on_click' ? signed(f.media_ms) : String(absMs(f.media_ms)))}
            </span>
          </span>
        )}
        <span className={cx(styles.colStat, styles.colEnd)}>
          <span className={styles.statLabel}>{t.tempo.hits}</span>
          <span className={cx(styles.statBig, f.firmeza !== 'firm' && styles.badText)}>{firm}</span>
          <span className={styles.statSub}>{t.spreadMs(absMs(f.firmeza_ms))}</span>
        </span>
      </div>
      <div className={styles.rulerWrap} role="img" aria-label={t.tempo.rulerLabel(side, firm)}>
        <Ruler mean={f.media_ms} spread={f.firmeza_ms} band={band} big />
      </div>
      <div className={styles.axis} aria-hidden="true">
        <span>{t.tempo.early}</span>
        <span className={styles.axisMid}>{t.tempo.click}</span>
        <span>{t.tempo.late}</span>
      </div>
      <div className={styles.legend} aria-hidden="true" data-optional="2">
        <span>
          <span className={styles.keyHatch} /> {t.tempo.legendInTime}
        </span>
        <span>
          <span className={styles.keyMean} /> {t.tempo.legendAverage}
        </span>
        <span>
          <span className={styles.keySpread} /> {t.tempo.legendSpread}
        </span>
      </div>
      <div className={cx(styles.qhead, styles.subHead)}>
        <span className={styles.lbl}>{t.tempo.drift}</span>
        <AnswerBadge answer={driftAnswer(r)} />
      </div>
      <div className={styles.quarters} role="img" aria-label={t.tempo.quartersLabel}>
        {tt.quartos_ms.map((v, k) => (
          <div key={k} className={styles.quarter}>
            <span className={styles.quarterLabel}>{quarterLabel(attempt.bars_played, k)}</span>
            <span className={styles.quarterRuler}>
              <Ruler mean={v} band={band} />
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

/** A largura das casas da folha, medida na aba. */
function useSheetLayout(grade: number, maxRows: number) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 330);
  return { ref, layout: sheetLayout(grade, width - SHEET_INSET, maxRows) };
}

/** Mãos: "Alguma nota escapa?" — o atraso médio de cada nota da sequência e direita contra esquerda. */
export function HandsPane({
  rudiment,
  result,
  page,
  onPage,
  maxRows,
}: {
  rudiment: Rudiment;
  result: AttemptResult;
  page: number;
  onPage: (p: number) => void;
  /** Linhas da folha por página: 2, ou 1 numa tela baixa demais. */
  maxRows: number;
}) {
  const { ref, layout } = useSheetLayout(rudiment.grade, maxRows);
  const pages = cyclePages(rudiment, layout.pageBeats);
  const p = Math.min(page, pages - 1);
  const items = cyclePage(rudiment, layout.pageBeats, p);
  const f = result.fatos.maos;
  const niveis = f.niveis ?? [];
  const worst = f.escapa?.indice;
  const look = (it: { indice: number }): CellLook => {
    const pos = result.posicoes[it.indice];
    const nivel = niveis[it.indice] ?? 'ok';
    const isWorst = worst === it.indice;
    return {
      tone: nivel === 'escapes' ? 'bad' : nivel === 'loose' ? 'loose' : undefined,
      edge: isWorst ? 'mark' : nivel === 'escapes' ? 'bad' : undefined,
      below: pos?.desvio_medio_ms == null ? '' : signed(pos.desvio_medio_ms),
      belowTone: isWorst ? 'mark' : nivel === 'escapes' ? 'bad' : undefined,
    };
  };
  const tt = result.tentativa;
  const band = tt.criterio_ms;
  const keys = (
    <span className={styles.keys} aria-hidden="true">
      <span>
        <span className={cx(styles.keyBox, styles.keyLoose)} />
        {t.maos.legendLoose}
      </span>
      <span>
        <span className={cx(styles.keyBox, styles.keyEscapes)} />
        {t.maos.legendEscapes}
      </span>
    </span>
  );
  const chips = (
    <PageChips
      pages={pages}
      page={p}
      label={(i) => pageLabel(layout.pageBeats, i)}
      onPage={onPage}
    />
  );
  const hand = (h: 'R' | 'L') => {
    const m = h === 'R' ? tt.direita : tt.esquerda;
    return (
      <div className={styles.hand}>
        <span className={styles.handLetter} aria-hidden="true">
          {h}
        </span>
        <span className={styles.handRuler} aria-hidden="true">
          <Ruler mean={m.media_ms} spread={m.firmeza_ms} band={band} />
        </span>
        <span className={styles.handPct} aria-hidden="true">
          {t.pct(roundPct(m.pct_no_tempo))}
        </span>
        <span className={styles.sr}>
          {t.maos.handLabel(h, signed(m.media_ms), roundPct(m.pct_no_tempo))}
        </span>
      </div>
    );
  };
  return (
    <div ref={ref}>
      <QHead question={t.maos.question} answer={handsEscapeAnswer(rudiment, result)} />
      <Caption
        text={
          pages > 1 ? (
            <span className={styles.captionKeys}>
              {t.maos.captionShort}
              {keys}
            </span>
          ) : (
            t.maos.caption
          )
        }
        right={pages > 1 ? chips : keys}
      />
      <AnalysisSheet
        items={items}
        grade={rudiment.grade}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        label={t.maos.sheetLabel}
      />
      <div className={cx(styles.qhead, styles.ruled)}>
        <span className={styles.lbl}>{t.maos.hands}</span>
        <AnswerBadge answer={handsSideAnswer(result)} />
      </div>
      {hand('R')}
      {hand('L')}
    </div>
  );
}

/** Dinâmica: "Os acentos saíram?" — a força média de cada nota, com o quanto variou. */
export function DynamicsPane({
  rudiment,
  attempt,
  page,
  onPage,
  maxRows,
}: {
  rudiment: Rudiment;
  attempt: PracticeAttempt;
  page: number;
  onPage: (p: number) => void;
  maxRows: number;
}) {
  const result = attempt.result;
  const { ref, layout } = useSheetLayout(rudiment.grade, maxRows);
  const answer = dynamicsAnswer(result);
  if (answer.notMeasured) {
    return (
      <div ref={ref}>
        <QHead question={t.dinamica.question} answer={answer} />
        <p className={styles.note}>{t.dinamica.notMeasured}</p>
      </div>
    );
  }
  const pages = cyclePages(rudiment, layout.pageBeats);
  const p = Math.min(page, pages - 1);
  const items = cyclePage(rudiment, layout.pageBeats, p);
  const tt = result.tentativa;
  const look = (it: { indice: number; accent: boolean }): CellLook => {
    const pos = result.posicoes[it.indice];
    const m = pos?.forca_media ?? 0;
    const sd = pos?.forca_dp ?? 0;
    const strongN = pos?.fortes ?? 0;
    const hits = pos?.batidas ?? 0;
    const missed = it.accent ? strongN < hits : strongN > 0;
    return {
      top: (
        <>
          <ForceBar value={m} tone={it.accent ? 'accent' : 'soft'} />
          {pos?.forca_media != null && <SpreadLine from={m - sd} to={m + sd} />}
        </>
      ),
      below: missed ? <span className={styles.missMark} /> : '',
    };
  };
  const hasGrace = rudiment.notas.some((n) => n.enfeite);
  const strongs = tt.acentos_fortes ?? 0;
  const fracas = result.fatos.dinamica.fracas;
  const stats: [string, string][] = [
    [t.dinamica.statAccents, tt.acentos ? t.dinamica.ratio(strongs, tt.acentos) : t.dinamica.dash],
    [t.dinamica.statExtra, String(tt.fortes_fora ?? 0)],
    hasGrace
      ? [
          t.dinamica.statGrace,
          tt.enfeite_medio_ms == null ? t.dinamica.dash : t.ms(String(absMs(tt.enfeite_medio_ms))),
        ]
      : [t.dinamica.statSoft, fracas ? t.dinamica.soft[fracas] : t.dinamica.dash],
  ];
  return (
    <div ref={ref}>
      <QHead question={t.dinamica.question} answer={answer} />
      <Caption
        text={(pages > 1 ? t.dinamica.captionShort : t.dinamica.caption)(
          result.medido.forca === 'estimado',
        )}
        right={
          <PageChips
            pages={pages}
            page={p}
            label={(i) => pageLabel(layout.pageBeats, i)}
            onPage={onPage}
          />
        }
      />
      <AnalysisSheet
        items={items}
        grade={rudiment.grade}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        bars
        strong={tt.limiar_forte}
        label={t.dinamica.sheetLabel}
      />
      <div className={styles.legend} aria-hidden="true" data-optional="2">
        <span>{t.dinamica.legendStrong}</span>
        <span>
          <span className={cx(styles.keyBar, styles.keyAccent)} /> {t.dinamica.legendAccent}
        </span>
        <span>
          <span className={styles.keyBar} /> {t.dinamica.legendSoft}
        </span>
        <span>
          <span className={styles.keyLine} /> {t.dinamica.legendSpread}
        </span>
        <span>
          <span className={styles.missMark} /> {t.dinamica.legendMissed}
        </span>
      </div>
      <div className={styles.stats} data-optional="3">
        {stats.map(([label, value]) => (
          <span key={label} className={styles.stat}>
            <span className={styles.statLabel}>{label}</span>
            <b className={styles.statValue}>{value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Notas: "Onde errou?" — as casas numeradas por compasso; tocar numa abre as notas dela. */
export function NotesPane({
  rudiment,
  result,
  bar,
  onBar,
  page,
  onPage,
  maxRows,
}: {
  rudiment: Rudiment;
  result: AttemptResult;
  bar: number;
  onBar: (bar: number) => void;
  page: number;
  onPage: (p: number) => void;
  maxRows: number;
}) {
  const { ref, layout } = useSheetLayout(rudiment.grade, maxRows);
  const n = barCount(result);
  const k = Math.max(1, Math.min(n, bar));
  const pages = 4 / layout.pageBeats;
  const p = Math.min(page, pages - 1);
  const items = barPage(rudiment, result, k, layout.pageBeats, p);
  const forceMeasured = result.medido.forca !== null;
  const look = (it: { accent: boolean; nota?: AttemptResult['notas'][number] }): CellLook => {
    const nota = it.nota;
    const late = lateNote(nota);
    const wrong = wrongForce(nota);
    return {
      top:
        forceMeasured && nota?.forca != null ? (
          <ForceBar value={nota.forca} tone={wrong ? 'bad' : it.accent ? 'accent' : 'soft'} />
        ) : undefined,
      tone: late ? 'bad' : undefined,
      edge: late || wrong ? 'bad' : undefined,
      below: nota ? (nota.desvio_ms == null ? t.notas.missed : signed(nota.desvio_ms)) : '',
      belowTone: late ? 'bad' : undefined,
    };
  };
  const barNotes = result.notas.filter((x) => x.compasso === k);
  const problems = barNotes.filter((x) => lateNote(x) || wrongForce(x)).length;
  const { force, time } = barProblems(result);
  const marked = [...new Set([...force, ...time])].sort((a, b) => a - b);
  const prev = [...marked].reverse().find((c) => c < k);
  const next = marked.find((c) => c > k);
  const go = (c: number) => {
    onBar(c);
    onPage(0);
  };

  const strip = useRef<HTMLDivElement>(null);
  // A faixa das casas rola de lado: só anda quando o compasso aberto sai da vista.
  useEffect(() => {
    const row = strip.current;
    const el = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !el) return;
    const left = el.offsetLeft;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (left + el.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = left + el.offsetWidth - row.clientWidth;
  }, [k]);

  return (
    <div ref={ref}>
      <QHead question={t.notas.question} answer={notesAnswer(result)} />
      <Caption
        text={(pages > 1 ? t.notas.captionShort : t.notas.caption)(k, n, problems)}
        right={
          <PageChips
            pages={pages}
            page={p}
            label={(i) => pageLabel(layout.pageBeats, i)}
            onPage={onPage}
          />
        }
      />
      <AnalysisSheet
        items={items}
        grade={rudiment.grade}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        bars={forceMeasured}
        strong={result.tentativa.limiar_forte}
        label={t.notas.sheetLabel(k)}
      />
      <div className={styles.barNav}>
        <button
          type="button"
          className={styles.arrow}
          aria-label={t.notas.prev}
          disabled={prev === undefined}
          onClick={() => {
            if (prev !== undefined) go(prev);
          }}
        >
          ‹<span className={styles.arrowMark} aria-hidden="true" />
        </button>
        <div ref={strip} className={styles.strip} role="group" aria-label={t.notas.stripLabel}>
          {Array.from({ length: n }, (_, i) => {
            const c = i + 1;
            const f = force.has(c);
            const tm = time.has(c);
            return (
              <button
                key={c}
                type="button"
                className={styles.casa}
                aria-current={c === k}
                aria-label={t.notas.barLabel(c, forceMeasured ? f : null, tm)}
                onClick={() => {
                  go(c);
                }}
              >
                {c}
                {f && <span className={styles.casaTop} aria-hidden="true" />}
                {tm && <span className={styles.casaBottom} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={styles.arrow}
          aria-label={t.notas.next}
          disabled={next === undefined}
          onClick={() => {
            if (next !== undefined) go(next);
          }}
        >
          ›<span className={styles.arrowMark} aria-hidden="true" />
        </button>
      </div>
      <p className={styles.stripLegend} aria-hidden="true" data-optional="2">
        <span className={styles.keyRed} />{' '}
        {t.notas.legend(forceMeasured, result.tentativa.criterio_ms)}
      </p>
    </div>
  );
}

/**
 * Notas do histórico (#297): "Qual nota escapa sempre?" — o atraso médio de cada nota da sequência
 * nas últimas 5 tentativas, na mesma folha da aba Mãos do resultado.
 */
export function HistoryNotesPane({
  rudiment,
  trends,
  page,
  onPage,
}: {
  rudiment: Rudiment;
  trends: HistoryTrends;
  page: number;
  onPage: (p: number) => void;
}) {
  const h = strings.practice.history.notas;
  const { ref, layout } = useSheetLayout(rudiment.grade, 2);
  const pages = cyclePages(rudiment, layout.pageBeats);
  const p = Math.min(page, pages - 1);
  const items = cyclePage(rudiment, layout.pageBeats, p);
  const n = trends.notas;
  const worst = n?.escapa;
  const look = (it: { indice: number }): CellLook => {
    const pos = n?.posicoes[it.indice];
    const nivel = pos?.nivel ?? 'ok';
    const isWorst = worst === it.indice;
    return {
      tone: nivel === 'escapes' ? 'bad' : nivel === 'loose' ? 'loose' : undefined,
      edge: isWorst ? 'mark' : nivel === 'escapes' ? 'bad' : undefined,
      below: pos?.desvio_medio_ms == null ? '' : signed(pos.desvio_medio_ms),
      belowTone: isWorst ? 'mark' : nivel === 'escapes' ? 'bad' : undefined,
    };
  };
  const keys = (
    <span className={styles.keys} aria-hidden="true">
      <span>
        <span className={cx(styles.keyBox, styles.keyLoose)} />
        {t.maos.legendLoose}
      </span>
      <span>
        <span className={cx(styles.keyBox, styles.keyEscapes)} />
        {t.maos.legendEscapes}
      </span>
    </span>
  );
  return (
    <div ref={ref}>
      <QHead question={h.question} answer={trendNotesAnswer(rudiment, trends)} />
      <Caption
        text={h.caption(n?.tentativas ?? 0)}
        right={
          pages > 1 ? (
            <PageChips
              pages={pages}
              page={p}
              label={(i) => pageLabel(layout.pageBeats, i)}
              onPage={onPage}
            />
          ) : (
            keys
          )
        }
      />
      <AnalysisSheet
        items={items}
        grade={rudiment.grade}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        label={h.sheetLabel}
      />
      <p className={styles.trendText}>{trendNotesText(rudiment, trends)}</p>
    </div>
  );
}
