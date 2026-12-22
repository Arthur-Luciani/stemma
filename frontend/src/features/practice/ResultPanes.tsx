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
  timingAnswer,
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
export function TimingPane({ attempt }: { attempt: PracticeAttempt }) {
  const r = attempt.result;
  const f = r.facts.timing;
  const tt = r.totals;
  const band = tt.criterion_ms;
  const firm = t.timing.firmness[f.firmness];
  // Som pelo Bluetooth (adendo de 19/12 da ADR 0039): o tempo foi medido em volta do atraso
  // calculado pelas batidas; no lugar do "Em média", o atraso do som e quanto ele andou.
  const sound = r.sound?.output === 'bluetooth' ? r.sound : null;
  // As batidas foram encaixadas pelos acentos numa nota vizinha (o atraso passou de meia casa).
  const slots = r.sound?.slots ?? 0;
  const side = sound ? t.timing.bluetoothRegular : t.timing.side[f.side];
  return (
    <>
      <QHead question={t.timing.question} answer={timingAnswer(r)} />
      <div className={styles.twoCols}>
        {sound ? (
          <span className={styles.colStat}>
            <span className={styles.statLabel}>{t.timing.bluetooth}</span>
            <span className={styles.statBig}>
              {sound.delay_ms != null
                ? t.timing.bluetoothDelay(Math.round(sound.delay_ms))
                : t.timing.bluetoothRegular}
            </span>
            <span className={styles.statSub}>
              {sound.delay_min_ms != null && sound.delay_max_ms != null
                ? t.timing.bluetoothRange(
                    Math.round(sound.delay_min_ms),
                    Math.round(sound.delay_max_ms),
                  )
                : t.timing.bluetoothRegular}
            </span>
          </span>
        ) : (
          <span className={styles.colStat}>
            <span className={styles.statLabel}>{t.timing.average}</span>
            <span className={cx(styles.statBig, f.side !== 'on_click' && styles.badText)}>
              {side}
            </span>
            <span className={cx(styles.statSub, slots !== 0 && styles.badText)}>
              {slots !== 0
                ? t.timing.shifted(slots)
                : t.ms(f.side === 'on_click' ? signed(f.mean_ms) : String(absMs(f.mean_ms)))}
            </span>
          </span>
        )}
        <span className={cx(styles.colStat, styles.colEnd)}>
          <span className={styles.statLabel}>{t.timing.hits}</span>
          <span className={cx(styles.statBig, f.firmness !== 'firm' && styles.badText)}>
            {firm}
          </span>
          <span className={styles.statSub}>{t.spreadMs(absMs(f.firmness_ms))}</span>
        </span>
      </div>
      <div className={styles.rulerWrap} role="img" aria-label={t.timing.rulerLabel(side, firm)}>
        <Ruler mean={f.mean_ms} spread={f.firmness_ms} band={band} big />
      </div>
      <div className={styles.axis} aria-hidden="true">
        <span>{t.timing.early}</span>
        <span className={styles.axisMid}>{t.timing.click}</span>
        <span>{t.timing.late}</span>
      </div>
      <div className={styles.legend} aria-hidden="true" data-optional="2">
        <span>
          <span className={styles.keyHatch} /> {t.timing.legendInTime}
        </span>
        <span>
          <span className={styles.keyMean} /> {t.timing.legendAverage}
        </span>
        <span>
          <span className={styles.keySpread} /> {t.timing.legendSpread}
        </span>
      </div>
      <div className={cx(styles.qhead, styles.subHead)}>
        <span className={styles.lbl}>{t.timing.drift}</span>
        <AnswerBadge answer={driftAnswer(r)} />
      </div>
      <div className={styles.quarters} role="img" aria-label={t.timing.quartersLabel}>
        {tt.quarters_ms.map((v, k) => (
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
function useSheetLayout(grid: number, maxRows: number) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, 330);
  return { ref, layout: sheetLayout(grid, width - SHEET_INSET, maxRows) };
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
  const { ref, layout } = useSheetLayout(rudiment.grid, maxRows);
  const pages = cyclePages(rudiment, layout.pageBeats);
  const p = Math.min(page, pages - 1);
  const items = cyclePage(rudiment, layout.pageBeats, p);
  const f = result.facts.hands;
  const levels = f.levels ?? [];
  const worst = f.escaping?.index;
  const look = (it: { index: number }): CellLook => {
    const pos = result.positions[it.index];
    const level = levels[it.index] ?? 'ok';
    const isWorst = worst === it.index;
    return {
      tone: level === 'escapes' ? 'bad' : level === 'loose' ? 'loose' : undefined,
      edge: isWorst ? 'mark' : level === 'escapes' ? 'bad' : undefined,
      below: pos?.mean_deviation_ms == null ? '' : signed(pos.mean_deviation_ms),
      belowTone: isWorst ? 'mark' : level === 'escapes' ? 'bad' : undefined,
    };
  };
  const tt = result.totals;
  const band = tt.criterion_ms;
  const keys = (
    <span className={styles.keys} aria-hidden="true">
      <span>
        <span className={cx(styles.keyBox, styles.keyLoose)} />
        {t.hands.legendLoose}
      </span>
      <span>
        <span className={cx(styles.keyBox, styles.keyEscapes)} />
        {t.hands.legendEscapes}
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
    const m = h === 'R' ? tt.right : tt.left;
    return (
      <div className={styles.hand}>
        <span className={styles.handLetter} aria-hidden="true">
          {h}
        </span>
        <span className={styles.handRuler} aria-hidden="true">
          <Ruler mean={m.mean_ms} spread={m.firmness_ms} band={band} />
        </span>
        <span className={styles.handPct} aria-hidden="true">
          {t.pct(roundPct(m.pct_in_time))}
        </span>
        <span className={styles.sr}>
          {t.hands.handLabel(h, signed(m.mean_ms), roundPct(m.pct_in_time))}
        </span>
      </div>
    );
  };
  return (
    <div ref={ref}>
      <QHead question={t.hands.question} answer={handsEscapeAnswer(rudiment, result)} />
      <Caption
        text={
          pages > 1 ? (
            <span className={styles.captionKeys}>
              {t.hands.captionShort}
              {keys}
            </span>
          ) : (
            t.hands.caption
          )
        }
        right={pages > 1 ? chips : keys}
      />
      <AnalysisSheet
        items={items}
        grid={rudiment.grid}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        label={t.hands.sheetLabel}
      />
      <div className={cx(styles.qhead, styles.ruled)}>
        <span className={styles.lbl}>{t.hands.hands}</span>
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
  const { ref, layout } = useSheetLayout(rudiment.grid, maxRows);
  const answer = dynamicsAnswer(result);
  if (answer.notMeasured) {
    return (
      <div ref={ref}>
        <QHead question={t.dynamics.question} answer={answer} />
        <p className={styles.note}>{t.dynamics.notMeasured}</p>
      </div>
    );
  }
  const pages = cyclePages(rudiment, layout.pageBeats);
  const p = Math.min(page, pages - 1);
  const items = cyclePage(rudiment, layout.pageBeats, p);
  const tt = result.totals;
  const look = (it: { index: number; accent: boolean }): CellLook => {
    const pos = result.positions[it.index];
    const m = pos?.mean_force ?? 0;
    const sd = pos?.force_sd ?? 0;
    const strongN = pos?.strong ?? 0;
    const hits = pos?.hits ?? 0;
    const missed = it.accent ? strongN < hits : strongN > 0;
    return {
      top: (
        <>
          <ForceBar value={m} tone={it.accent ? 'accent' : 'soft'} />
          {pos?.mean_force != null && <SpreadLine from={m - sd} to={m + sd} />}
        </>
      ),
      below: missed ? <span className={styles.missMark} /> : '',
    };
  };
  const hasGrace = rudiment.notes.some((n) => n.grace);
  const strongs = tt.accents_strong ?? 0;
  const soft = result.facts.dynamics.soft;
  const stats: [string, string][] = [
    [t.dynamics.statAccents, tt.accents ? t.dynamics.ratio(strongs, tt.accents) : t.dynamics.dash],
    [t.dynamics.statExtra, String(tt.strong_misplaced ?? 0)],
    hasGrace
      ? [
          t.dynamics.statGrace,
          tt.mean_grace_ms == null ? t.dynamics.dash : t.ms(String(absMs(tt.mean_grace_ms))),
        ]
      : [t.dynamics.statSoft, soft ? t.dynamics.soft[soft] : t.dynamics.dash],
  ];
  return (
    <div ref={ref}>
      <QHead question={t.dynamics.question} answer={answer} />
      <Caption
        text={(pages > 1 ? t.dynamics.captionShort : t.dynamics.caption)(
          result.measured.force === 'estimated',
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
        grid={rudiment.grid}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        bars
        strong={tt.strong_threshold}
        label={t.dynamics.sheetLabel}
      />
      <div className={styles.legend} aria-hidden="true" data-optional="2">
        <span>{t.dynamics.legendStrong}</span>
        <span>
          <span className={cx(styles.keyBar, styles.keyAccent)} /> {t.dynamics.legendAccent}
        </span>
        <span>
          <span className={styles.keyBar} /> {t.dynamics.legendSoft}
        </span>
        <span>
          <span className={styles.keyLine} /> {t.dynamics.legendSpread}
        </span>
        <span>
          <span className={styles.missMark} /> {t.dynamics.legendMissed}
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
  const { ref, layout } = useSheetLayout(rudiment.grid, maxRows);
  const n = barCount(result);
  const k = Math.max(1, Math.min(n, bar));
  const pages = 4 / layout.pageBeats;
  const p = Math.min(page, pages - 1);
  const items = barPage(rudiment, result, k, layout.pageBeats, p);
  const forceMeasured = result.measured.force !== null;
  const look = (it: { accent: boolean; note?: AttemptResult['notes'][number] }): CellLook => {
    const note = it.note;
    const late = lateNote(note);
    const wrong = wrongForce(note);
    return {
      top:
        forceMeasured && note?.force != null ? (
          <ForceBar value={note.force} tone={wrong ? 'bad' : it.accent ? 'accent' : 'soft'} />
        ) : undefined,
      tone: late ? 'bad' : undefined,
      edge: late || wrong ? 'bad' : undefined,
      below: note ? (note.deviation_ms == null ? t.notes.missed : signed(note.deviation_ms)) : '',
      belowTone: late ? 'bad' : undefined,
    };
  };
  const barNotes = result.notes.filter((x) => x.bar === k);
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
      <QHead question={t.notes.question} answer={notesAnswer(result)} />
      <Caption
        text={(pages > 1 ? t.notes.captionShort : t.notes.caption)(k, n, problems)}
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
        grid={rudiment.grid}
        rowBeats={layout.rowBeats}
        cell={layout.cell}
        firstBeat={p * layout.pageBeats}
        look={look}
        bars={forceMeasured}
        strong={result.totals.strong_threshold}
        label={t.notes.sheetLabel(k)}
      />
      <div className={styles.barNav}>
        <button
          type="button"
          className={styles.arrow}
          aria-label={t.notes.prev}
          disabled={prev === undefined}
          onClick={() => {
            if (prev !== undefined) go(prev);
          }}
        >
          ‹<span className={styles.arrowMark} aria-hidden="true" />
        </button>
        <div ref={strip} className={styles.strip} role="group" aria-label={t.notes.stripLabel}>
          {Array.from({ length: n }, (_, i) => {
            const c = i + 1;
            const f = force.has(c);
            const tm = time.has(c);
            return (
              <button
                key={c}
                type="button"
                className={styles.barBox}
                aria-current={c === k}
                aria-label={t.notes.barLabel(c, forceMeasured ? f : null, tm)}
                onClick={() => {
                  go(c);
                }}
              >
                {c}
                {f && <span className={styles.barBoxTop} aria-hidden="true" />}
                {tm && <span className={styles.barBoxBottom} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className={styles.arrow}
          aria-label={t.notes.next}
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
        {t.notes.legend(forceMeasured, result.totals.criterion_ms)}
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
  const h = strings.practice.history.notes;
  const { ref, layout } = useSheetLayout(rudiment.grid, 2);
  const pages = cyclePages(rudiment, layout.pageBeats);
  const p = Math.min(page, pages - 1);
  const items = cyclePage(rudiment, layout.pageBeats, p);
  const n = trends.notes;
  const worst = n?.escaping;
  const look = (it: { index: number }): CellLook => {
    const pos = n?.positions[it.index];
    const level = pos?.level ?? 'ok';
    const isWorst = worst === it.index;
    return {
      tone: level === 'escapes' ? 'bad' : level === 'loose' ? 'loose' : undefined,
      edge: isWorst ? 'mark' : level === 'escapes' ? 'bad' : undefined,
      below: pos?.mean_deviation_ms == null ? '' : signed(pos.mean_deviation_ms),
      belowTone: isWorst ? 'mark' : level === 'escapes' ? 'bad' : undefined,
    };
  };
  const keys = (
    <span className={styles.keys} aria-hidden="true">
      <span>
        <span className={cx(styles.keyBox, styles.keyLoose)} />
        {t.hands.legendLoose}
      </span>
      <span>
        <span className={cx(styles.keyBox, styles.keyEscapes)} />
        {t.hands.legendEscapes}
      </span>
    </span>
  );
  return (
    <div ref={ref}>
      <QHead question={h.question} answer={trendNotesAnswer(rudiment, trends)} />
      <Caption
        text={h.caption(n?.attempts ?? 0)}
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
        grid={rudiment.grid}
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
