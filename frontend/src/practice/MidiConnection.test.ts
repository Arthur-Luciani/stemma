import { FakeDrum } from '../test/midi';
import { MidiConnection, MidiDisconnectedError, type BluetoothLike } from './MidiConnection';
import type { MidiMessage } from './ports/bleMidi';
import { fromHex } from './ports/midiBytes';

function setup(bluetooth?: BluetoothLike) {
  const drum = new FakeDrum();
  let clock = 0;
  const connection = new MidiConnection(() => ({
    bluetooth: bluetooth ?? drum.bluetooth,
    now: () => (clock += 10),
  }));
  const messages: MidiMessage[] = [];
  connection.onMessage((m) => messages.push(m));
  const onChange = vi.fn();
  connection.onStateChange(onChange);
  return { drum, connection, messages, onChange };
}

describe('conexão com a bateria (#332)', () => {
  it('sem Bluetooth no navegador, não há o que conectar', async () => {
    const connection = new MidiConnection(() => ({ now: () => 0 }));
    expect(connection.state).toEqual({ kind: 'unsupported' });
    await connection.connect();
    expect(connection.state).toEqual({ kind: 'unsupported' });
  });

  it('conecta, recebe com a hora da chegada e percebe a queda', async () => {
    const { drum, connection, messages, onChange } = setup();
    expect(connection.state).toEqual({ kind: 'disconnected' });
    const connecting = connection.connect();
    expect(connection.state).toEqual({ kind: 'connecting' });
    await connecting;
    expect(connection.state).toEqual({ kind: 'connected', name: 'TD-07' });
    drum.packet([0x80, 0x8a, 0x99, 38, 40, 0x9e, 38, 110], 3000);
    expect(messages).toEqual([
      { bytes: [0x99, 38, 40], t: 2980, packetMs: 10 },
      { bytes: [0x99, 38, 110], t: 3000, packetMs: 30 },
    ]);

    drum.drop();
    expect(connection.state).toEqual({ kind: 'disconnected' });
    expect(onChange).toHaveBeenCalledTimes(3);
    await expect(connection.send([0xc9, 49])).rejects.toBeInstanceOf(MidiDisconnectedError);

    // Conectar de novo no mesmo aparelho: cada batida chega uma vez só.
    await connection.connect();
    messages.length = 0;
    drum.hit(38, 100, 4000);
    expect(messages).toHaveLength(1);
  });

  it('junta uma resposta que chegou em dois pacotes', async () => {
    const { drum, connection, messages } = setup();
    await connection.connect();
    const reply = fromHex('F0 41 10 00 00 00 75 12 03 62 4A 00 00 00 05 0E 3E F7');
    drum.packet([0x80, 0x80, ...reply.slice(0, 12)], 100);
    expect(messages).toEqual([]);
    drum.packet([0x80, ...reply.slice(12, -1), 0x81, 0xf7], 115);
    expect(messages.map((m) => m.bytes)).toEqual([reply]);
  });

  it('fechar a lista do Chrome volta como estava; erro mostra a falha', async () => {
    const cancelled = Object.assign(new Error('sem escolha'), { name: 'NotFoundError' });
    const closed = setup({ requestDevice: () => Promise.reject(cancelled) }).connection;
    await closed.connect();
    expect(closed.state).toEqual({ kind: 'disconnected' });

    const failing = setup({ requestDevice: () => Promise.reject(new Error('GATT')) }).connection;
    await failing.connect();
    expect(failing.state).toEqual({ kind: 'disconnected', failed: true });
  });

  it('se cair enquanto conecta, é falha', async () => {
    const { drum, connection } = setup();
    const { connect } = drum.device.gatt;
    vi.spyOn(drum.device.gatt, 'connect').mockImplementationOnce(() => {
      drum.drop();
      return connect();
    });
    await connection.connect();
    expect(connection.state).toEqual({ kind: 'disconnected', failed: true });
  });

  it('desfazer no meio da conexão solta o aparelho', async () => {
    const { drum, connection } = setup();
    const connecting = connection.connect();
    connection.close();
    await connecting;
    expect(connection.state).toEqual({ kind: 'disconnected' });
    expect(drum.device.gatt.disconnect).toHaveBeenCalled();
  });

  describe('mandar', () => {
    it('uma escrita por vez, na ordem, com a hora de cada uma', async () => {
      const { drum, connection } = setup();
      await connection.connect();
      let release: () => void = () => undefined;
      drum.onWrite = () =>
        new Promise((resolve) => {
          release = resolve;
        });
      const first = connection.send([0xc9, 49]);
      const second = connection.send([0x99, 57, 127], [0x99, 52, 82]);
      await Promise.resolve();
      expect(drum.received).toEqual([]);
      drum.onWrite = null;
      release();
      const [a, b] = [await first, await second];
      expect(drum.received).toEqual([
        [0xc9, 49],
        [0x99, 57, 127],
        [0x99, 52, 82],
      ]);
      expect(drum.packets).toHaveLength(2);
      expect(a.doneMs).toBeGreaterThan(a.calledMs);
      expect(b.calledMs).toBeGreaterThanOrEqual(a.doneMs);
    });

    it('uma escrita que falha não segura as próximas', async () => {
      const { drum, connection } = setup();
      await connection.connect();
      drum.onWrite = () => Promise.reject(new Error('GATT'));
      const failed = connection.send([0xc9, 49]);
      await expect(failed).rejects.toThrow('GATT');
      drum.onWrite = null;
      await connection.send([0xc9, 11]);
      expect(drum.received).toEqual([[0xc9, 11]]);
    });

    it('o que estava na fila quando a bateria caiu não sai na conexão seguinte', async () => {
      const { drum, connection } = setup();
      await connection.connect();
      const late = connection.send([0xc9, 49]);
      drum.drop();
      await expect(late).rejects.toBeInstanceOf(MidiDisconnectedError);
      await connection.connect();
      expect(drum.received).toEqual([]);
    });
  });
});
