import { ApiError } from '../api/client';
import type { DrumSetupRequest, DrumSetupStep } from '../api/types';
import { FakeDrum } from '../test/midi';
import { DrumSetup, RESTORE_SETTLE_MS } from './DrumSetup';
import { MidiConnection } from './MidiConnection';
import { fromHex, toHex } from './ports/midiBytes';

const READ_KIT = 'F0 41 10 00 00 00 75 11 00 00 00 00 00 00 00 01 7F F7';
const KIT_12 = 'F0 41 10 00 00 00 75 12 00 00 00 00 0B 75 F7';
const TO_50 = 'C9 31';
const TO_12 = 'C9 0B';

const step = (s: Partial<DrumSetupStep>): DrumSetupStep => ({
  profile: 'td07',
  session: 's1',
  send: [],
  await_replies: 0,
  timeout_ms: 1000,
  wait_ms: 0,
  restore: [],
  done: false,
  ...s,
});

/** O preparo resumido: lê o kit, muda para o 50 e acaba. */
const SCRIPT = [
  step({ send: [READ_KIT], await_replies: 1 }),
  step({ send: [TO_50], wait_ms: 800, restore: [TO_12] }),
  step({ restore: [TO_12], done: true }),
];

function setup(script: (DrumSetupStep | Error)[] = SCRIPT) {
  const drum = new FakeDrum();
  // A bateria responde à leitura do kit.
  drum.onMessage = (bytes) => {
    if (toHex(bytes) === READ_KIT) drum.send(fromHex(KIT_12), 0);
  };
  const connection = new MidiConnection(() => ({ bluetooth: drum.bluetooth, now: () => 0 }));
  const asked: DrumSetupRequest[] = [];
  const steps = [...script];
  const advance = vi.fn((body: DrumSetupRequest) => {
    asked.push(body);
    const next = steps.shift();
    if (!next) throw new Error('sem passo');
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  const drumSetup = new DrumSetup({ connection, advance });
  const received = () => drum.received.map(toHex);
  return { drum, connection, drumSetup, asked, steps, received };
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe('preparo da bateria (#332)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ao conectar, repassa as mensagens, devolve as respostas e espera o que o PC pede', async () => {
    const { connection, drumSetup, asked, received } = setup();
    drumSetup.enter();
    await tick();
    expect(asked).toEqual([]);
    expect(drumSetup.state).toEqual({ kind: 'idle' });

    await connection.connect();
    expect(drumSetup.state).toEqual({ kind: 'preparing' });
    await tick();
    expect(asked).toEqual([
      { device_name: 'TD-07', replies: [] },
      { device_name: 'TD-07', session: 's1', replies: [KIT_12] },
    ]);
    expect(received()).toEqual([READ_KIT, TO_50]);
    await tick(799);
    expect(asked).toHaveLength(2);
    await tick(1);
    expect(asked).toHaveLength(3);
    expect(drumSetup.state).toEqual({ kind: 'ready', profile: 'td07' });
  });

  it('sair da Prática manda a volta, uma vez só', async () => {
    const { connection, drumSetup, received } = setup();
    await connection.connect();
    drumSetup.enter();
    await tick(800);
    drumSetup.leave();
    await tick();
    expect(received()).toEqual([READ_KIT, TO_50, TO_12]);
    expect(drumSetup.state).toEqual({ kind: 'idle' });
    drumSetup.leave();
    await tick();
    expect(received()).toHaveLength(3);
  });

  it('sair no meio para o preparo, e a volta vai depois do que já saiu', async () => {
    const { connection, drumSetup, asked, received } = setup();
    await connection.connect();
    drumSetup.enter();
    // Mudou de kit e está na espera.
    await tick(300);
    drumSetup.leave();
    await tick(5000);
    expect(received()).toEqual([READ_KIT, TO_50, TO_12]);
    expect(asked).toHaveLength(2);
    expect(drumSetup.state).toEqual({ kind: 'idle' });
  });

  it('antes de mexer na bateria, sair não manda nada', async () => {
    const { drum, connection, drumSetup, received } = setup();
    drum.onMessage = null;
    await connection.connect();
    drumSetup.enter();
    await tick(500);
    drumSetup.leave();
    await tick(5000);
    expect(received()).toEqual([READ_KIT]);
  });

  it('fechar o app também volta ao kit de antes', async () => {
    const { connection, drumSetup, received } = setup();
    await connection.connect();
    drumSetup.enter();
    await tick(800);
    window.dispatchEvent(new Event('pagehide'));
    await tick();
    expect(received().at(-1)).toBe(TO_12);
    drumSetup.leave();
  });

  it('voltar à Prática prepara de novo, depois de a bateria assentar no kit de antes', async () => {
    const { connection, drumSetup, asked, steps } = setup();
    await connection.connect();
    drumSetup.enter();
    await tick(800);
    drumSetup.leave();
    steps.push(...SCRIPT);
    drumSetup.enter();
    expect(drumSetup.state).toEqual({ kind: 'preparing' });
    await tick(RESTORE_SETTLE_MS - 1);
    expect(asked).toHaveLength(3);
    await tick(1);
    expect(asked[3]).toEqual({ device_name: 'TD-07', replies: [] });
    await tick(800);
    expect(drumSetup.state).toEqual({ kind: 'ready', profile: 'td07' });
  });

  it('a leitura sem resposta espera o prazo e segue com o que chegou', async () => {
    const { drum, connection, drumSetup, asked } = setup();
    drum.onMessage = null;
    await connection.connect();
    drumSetup.enter();
    await tick();
    // Uma batida no meio não é resposta.
    drum.hit(38, 100, 0);
    await tick(999);
    expect(asked).toHaveLength(1);
    await tick(1);
    expect(asked[1]).toMatchObject({ session: 's1', replies: [] });
  });

  it('a resposta em dois pacotes conta como uma', async () => {
    const { drum, connection, drumSetup, asked } = setup();
    drum.onMessage = null;
    await connection.connect();
    drumSetup.enter();
    await tick();
    const reply = fromHex(KIT_12);
    drum.packet([0x80, 0x80, ...reply.slice(0, 9)], 0);
    await tick();
    expect(asked).toHaveLength(1);
    drum.packet([0x80, ...reply.slice(9, -1), 0x80, 0xf7], 0);
    await tick();
    expect(asked[1]).toMatchObject({ replies: [KIT_12] });
  });

  it('se a bateria cai, para; conectar de novo recomeça', async () => {
    const { drum, connection, drumSetup, asked, steps, received } = setup();
    drumSetup.enter();
    await connection.connect();
    await tick(300);
    drum.drop();
    expect(drumSetup.state).toEqual({ kind: 'idle' });
    await tick(5000);
    expect(asked).toHaveLength(2);
    steps.splice(0, steps.length, ...SCRIPT);
    await connection.connect();
    await tick(800);
    expect(asked[2]).toEqual({ device_name: 'TD-07', replies: [] });
    expect(drumSetup.state).toEqual({ kind: 'ready', profile: 'td07' });
    expect(received()).toEqual([READ_KIT, TO_50, READ_KIT, TO_50]);
  });

  it('bateria que o PC não conhece: nada a mandar', async () => {
    const { connection, drumSetup, received } = setup([
      step({ profile: null, session: null, done: true }),
    ]);
    await connection.connect();
    drumSetup.enter();
    await tick();
    expect(drumSetup.state).toEqual({ kind: 'ready', profile: null });
    drumSetup.leave();
    await tick();
    expect(received()).toEqual([]);
  });

  it('o PC recusou: fica o motivo dele', async () => {
    const { connection, drumSetup } = setup([
      new ApiError(409, 'drum_setup_no_reply', 'A bateria parou de responder.'),
    ]);
    await connection.connect();
    drumSetup.enter();
    await tick();
    expect(drumSetup.state).toEqual({
      kind: 'failed',
      message: 'A bateria parou de responder.',
    });
  });

  it('preparar de novo depois da falha recomeça na mesma conexão (#334)', async () => {
    const { connection, drumSetup, asked } = setup([
      new ApiError(409, 'drum_setup_no_reply', 'A bateria parou de responder.'),
      ...SCRIPT,
    ]);
    await connection.connect();
    drumSetup.enter();
    await tick();
    drumSetup.retry();
    expect(drumSetup.state).toEqual({ kind: 'preparing' });
    await tick(800);
    expect(asked[1]).toEqual({ device_name: 'TD-07', replies: [] });
    expect(drumSetup.state).toEqual({ kind: 'ready', profile: 'td07' });
    // Pronta, não há o que tentar de novo.
    drumSetup.retry();
    expect(drumSetup.state.kind).toBe('ready');
    drumSetup.leave();
  });

  it('a escrita falhou: não há motivo do PC para mostrar', async () => {
    const { drum, connection, drumSetup } = setup();
    drum.onWrite = () => Promise.reject(new Error('GATT'));
    await connection.connect();
    drumSetup.enter();
    await tick();
    expect(drumSetup.state).toEqual({ kind: 'failed' });
  });
});
