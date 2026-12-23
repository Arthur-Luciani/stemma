import { playedClicks, measureLatency } from './calibration';

const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * 750);

describe('calibração (#294)', () => {
  it('mede o atraso típico e quanto varia', () => {
    const delays = [30, 28, 34, 31, 29, 27, 33, 30, 32, 26, 35, 30];
    const hits = clicks.map((c, i) => c + (delays[i] ?? 0));
    const l = measureLatency(hits, clicks);
    expect(l).toMatchObject({ ms: 30, hits: 12, clicks: 12 });
    expect(l?.spread).toBeGreaterThan(2);
    expect(l?.spread).toBeLessThan(4);
  });

  it('batida extra e clique sem batida não estragam a medida', () => {
    const hits = clicks
      .filter((_, i) => i !== 3)
      .map((c) => c + 40)
      .concat([(clicks[5] ?? 0) + 300]);
    expect(measureLatency(hits, clicks)).toMatchObject({ ms: 40, hits: 11, spread: 0 });
  });

  it('com poucas batidas junto com o clique não mede', () => {
    const hits = clicks.slice(0, 5).map((c) => c + 20);
    expect(measureLatency(hits, clicks)).toBeNull();
    expect(measureLatency([], clicks)).toBeNull();
  });

  it('dos sons tocados, só os cliques contam', () => {
    expect(
      playedClicks({
        sounds: [
          { t: 200, kind: 'click' },
          { t: 100, kind: 'strongClick' },
          { t: 150, kind: 'tap' },
        ],
      }),
    ).toEqual([100, 200]);
  });
});
