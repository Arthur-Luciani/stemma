import target from '../door/DoorTarget.module.css';
import {
  measure,
  moveTo,
  passageMode,
  passageVars,
  sameRects,
  type PassageRects,
  type Rect,
} from './openMixer';

const rect = (left: number, top: number, width: number, height: number): Rect => ({
  left,
  top,
  width,
  height,
});

/** Um elemento com o retângulo dado (o jsdom não faz layout). */
function box(html: string, rects: Record<string, Rect>): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  for (const [selector, r] of Object.entries(rects)) {
    const found = el.querySelector(selector);
    if (!found) throw new Error(selector);
    found.getBoundingClientRect = () => ({ ...r, x: r.left, y: r.top }) as DOMRect;
  }
  return el;
}

const phone: PassageRects = {
  cover: [rect(59, 56, 272, 272), rect(31, 73, 44, 44)],
  tape: rect(16, 486, 357, 70),
  wave: rect(31, 196, 322, 63),
};

describe('passagem Pronta → mixer (#129 PR 4)', () => {
  it('a capa de 272 vira o ícone de 44: translada e encolhe por igual (R17-Abrir-Mixer)', () => {
    expect(moveTo(phone.cover[0], phone.cover[1])).toEqual({
      dx: -28,
      dy: 17,
      sx: 44 / 272,
      sy: 44 / 272,
    });
  });

  it('a fita vai até o retângulo da onda do visor', () => {
    const vars = passageVars(phone);
    expect(vars['--tape-x']).toBe('16px');
    expect(vars['--tape-dy']).toBe('-290px');
    expect(Number(vars['--tape-sx'])).toBeCloseTo(322 / 357);
    expect(Number(vars['--tape-sy'])).toBeCloseTo(63 / 70);
    expect(vars['--cover-w']).toBe('272px');
  });

  it('no PC, cada camada da fita desce até a sua faixa', () => {
    const tape = rect(600, 500, 700, 96);
    const lanes = {
      vocals: rect(300, 120, 1000, 150),
      drums: rect(300, 280, 1000, 150),
      bass: rect(300, 440, 1000, 150),
      other: rect(300, 600, 1000, 150),
    };
    const vars = passageVars({
      cover: [rect(80, 140, 480, 480), rect(24, 20, 72, 72)],
      tape,
      lanes,
    });
    expect(vars['--lane-vocals-dy']).toBe('-380px');
    expect(vars['--lane-other-dy']).toBe('100px');
    expect(Number(vars['--lane-drums-sx'])).toBeCloseTo(1000 / 700);
  });

  it('com menos movimento, ou sem onde pousar, é um fade', () => {
    expect(passageMode(phone, false, false)).toBe('phone');
    expect(passageMode(phone, true, false)).toBe('pc');
    expect(passageMode(phone, false, true)).toBe('fade');
    expect(passageMode(null, false, false)).toBe('fade');
  });

  it('só parte com o pouso parado (meio px de folga)', () => {
    const moved = { ...phone, wave: rect(31, 199, 322, 63) };
    expect(sameRects(phone, { ...phone, wave: rect(31.2, 196, 322, 63) })).toBe(true);
    expect(sameRects(phone, moved)).toBe(false);
  });

  it('mede as origens no acompanhamento e os pousos no mixer; sem a onda, nada', () => {
    const track = box(
      '<span data-passage-from="cover"></span><span data-passage-from="tape"></span>',
      { '[data-passage-from="cover"]': phone.cover[0], '[data-passage-from="tape"]': phone.tape },
    );
    const landing = target.landing ?? '';
    const mixer = box(
      `<span class="${landing}"></span><div data-passage="wave"><span data-led-wave="stack"></span></div>`,
      { [`.${landing}`]: phone.cover[1], '[data-led-wave]': phone.wave ?? rect(0, 0, 0, 0) },
    );
    expect(measure(track, mixer, false)).toEqual(phone);
    // O PC procura as faixas, que este mixer não tem.
    expect(measure(track, mixer, true)).toBeNull();
    mixer.querySelector('[data-passage="wave"]')?.remove();
    expect(measure(track, mixer, false)).toBeNull();
  });

  it('no PC, mede a onda de cada uma das 4 faixas', () => {
    const track = box(
      '<span data-passage-from="cover"></span><span data-passage-from="tape"></span>',
      { '[data-passage-from="cover"]': phone.cover[0], '[data-passage-from="tape"]': phone.tape },
    );
    const landing = target.landing ?? '';
    const stems = ['vocals', 'drums', 'bass', 'other'] as const;
    const lanes = stems.map(
      (stem) => `<section data-passage="lane-${stem}"><span data-led-wave="lane"></span></section>`,
    );
    const rects = Object.fromEntries(
      stems.map((stem, i) => [
        `[data-passage="lane-${stem}"] [data-led-wave]`,
        rect(300, 120 + i * 160, 1000, 150),
      ]),
    );
    const mixer = box(`<span class="${landing}"></span>${lanes.join('')}`, {
      [`.${landing}`]: phone.cover[1],
      ...rects,
    });
    const measured = measure(track, mixer, true);
    expect(measured?.lanes?.bass).toEqual(rect(300, 440, 1000, 150));
    expect(passageMode(measured, true, false)).toBe('pc');
  });
});
