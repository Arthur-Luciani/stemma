"""O ClockSync (issues #328, #330 e #349, ADR 0040), com brutos simulados nas duas saídas."""

from collections.abc import Callable

import pytest

from app.domain.practice.clock_sync import (
    CalibrationMeasure,
    ClockReading,
    ClockSync,
    MicArrival,
    PlayedSound,
    measure_between_clicks,
    measure_on_clicks,
    output_delay_ms,
)
from app.domain.practice.constants import CALIB_MIN_TAPS
from app.domain.practice.mic_force import estimated_force

T0 = 10420.0
BEATS = [0.0, 500.0, 1000.0, 1500.0]


def reading(**extra: float | None) -> ClockReading:
    values: dict[str, float | None] = {
        "perf_ms": 10500.0,
        "ctx_ms": 4000.0,
        "out_ctx_ms": 3700.0,
        "out_perf_ms": 10450.0,
        "declared_delay_ms": 17.0,
        **extra,
    }
    return ClockReading(**values)  # type: ignore[arg-type]


# ---------------------------------------------------------------------------- bateria


def test_bateria_sem_calibracao_so_desconta_o_primeiro_tempo() -> None:
    synced = ClockSync().drum(T0, [T0 + b + 42 for b in BEATS], [])

    assert synced.times == [b + 42 for b in BEATS]
    assert synced.report.output == "drum_midi"
    assert synced.report.t0_ms == T0
    assert (synced.report.offset_ms, synced.report.offset_source) == (0.0, "none")
    assert (synced.report.sound_late_ms, synced.report.sound_late_max_ms) == (None, None)
    assert synced.report.output_delay_ms is None


def test_bateria_soma_a_constante_da_calibracao() -> None:
    synced = ClockSync(-42.0).drum(T0, [T0 + b + 42 for b in BEATS], [])

    assert synced.times == BEATS
    assert (synced.report.offset_ms, synced.report.offset_source) == (-42.0, "calibration")


def test_calibracao_de_constante_zero_nao_e_falta_de_calibracao() -> None:
    assert ClockSync(0.0).drum(T0, [T0], []).report.offset_source == "calibration"


def test_o_som_atrasado_aparece_na_conta_e_nao_muda_as_batidas() -> None:
    # A página parou por um instante: um som saiu 300 ms depois do planejado.
    late = [1.0, 1.0, 300.0, 2.0]
    sounds = [PlayedSound(b, T0 + b + d) for b, d in zip(BEATS, late, strict=True)]
    synced = ClockSync().drum(T0, [T0 + b for b in BEATS], sounds)

    assert synced.times == BEATS
    assert (synced.report.sound_late_ms, synced.report.sound_late_max_ms) == (1.5, 300.0)


# ---------------------------------------------------------------------------- alto-falante


def test_microfone_tira_o_atraso_medido_na_tentativa() -> None:
    arrivals = [MicArrival(T0 + b + 61, 61.0) for b in BEATS]
    synced = ClockSync().speaker(T0, arrivals, [], [])

    assert synced.times == BEATS
    assert (synced.report.offset_ms, synced.report.offset_source) == (-61.0, "mic_delay")


def test_microfone_nao_corrige_em_dobro() -> None:
    arrivals = [MicArrival(T0 + b + 61, 61.0) for b in BEATS]
    synced = ClockSync(-58.0).speaker(T0, arrivals, [], [])

    assert synced.times == BEATS
    assert synced.report.offset_source == "mic_delay"


def test_microfone_sem_clique_para_medir_usa_a_calibracao() -> None:
    arrivals = [MicArrival(T0 + b + 58, None) for b in BEATS]
    synced = ClockSync(-58.0).speaker(T0, arrivals, [], [])

    assert synced.times == BEATS
    assert (synced.report.offset_ms, synced.report.offset_source) == (-58.0, "calibration")


def test_microfone_sem_nenhuma_medida_fica_como_veio() -> None:
    synced = ClockSync().speaker(T0, [MicArrival(T0 + 58, None)], [], [])

    assert synced.times == [58.0]
    assert synced.report.offset_source == "none"


def test_atraso_da_saida_e_so_informado() -> None:
    clock = [reading(), reading(ctx_ms=4010.0), reading(ctx_ms=4500.0)]
    synced = ClockSync().speaker(T0, [MicArrival(T0, None)], [], clock)

    # Em 10500 se ouve o instante 3750 do contexto, que já está em 4000, 4010 e 4500.
    assert synced.report.output_delay_ms == 260.0
    assert synced.times == [0.0]


@pytest.mark.parametrize(
    ("clock", "expected"),
    [
        (reading(), 250.0),
        # Sem o par do `getOutputTimestamp`, ou antes de o áudio sair, vale o declarado.
        (reading(out_ctx_ms=None, out_perf_ms=None), 17.0),
        (reading(out_ctx_ms=0.0, out_perf_ms=0.0), 17.0),
        # Uma leitura ruim fica entre 0 e 1 s.
        (reading(ctx_ms=3000.0), 0.0),
        (reading(ctx_ms=9000.0), 1000.0),
    ],
)
def test_atraso_da_saida_numa_leitura(clock: ClockReading, expected: float) -> None:
    assert output_delay_ms(clock) == expected


# ---------------------------------------------------------------------------- calibração

# Uma mão de verdade: cada batida um pouco antes ou depois. A mediana é 0.
HAND = [-9.0, 4.0, 0.0, 7.0, -3.0, 0.0, 2.0, -6.0, 9.0, -1.0, 0.0, 3.0]

# Bateria: junto com o clique, a 80 BPM (#349).
BEAT = 750.0
ON = [T0 + i * BEAT for i in range(12)]


@pytest.mark.parametrize("delay", [42.0, 0.0, 70.0, 200.0, -60.0, -130.0])
def test_junto_com_o_clique_mede_o_atraso_da_batida(delay: float) -> None:
    """42 ms é o da TD-07 na #322; negativo, quem adianta mais do que a bateria atrasa."""
    measure = measure_on_clicks(ON, [c + delay + h for c, h in zip(ON, HAND, strict=True)])

    assert (measure.asked, measure.taps, measure.off_beat) == (12, 12, 0)
    assert (measure.constant_ms, measure.spread_ms) == (-delay, 5.1)


@pytest.mark.parametrize("delay", [300.0, BEAT / 2, BEAT / 2 + 42, BEAT - 200])
def test_longe_do_clique_nao_vira_batida_do_clique_vizinho(delay: float) -> None:
    """Quem bate no meio dos cliques não ganha um atraso negativo enorme."""
    measure = measure_on_clicks(ON, [c + delay for c in ON])
    assert (measure.taps, measure.off_beat, measure.constant_ms) == (0, 12, None)


def test_bater_nos_cliques_de_ouvir_nao_conta() -> None:
    early = [T0 - i * BEAT + 42 for i in range(1, 5)]
    measure = measure_on_clicks(ON, early + [c + 42 for c in ON])
    assert (measure.taps, measure.off_beat, measure.constant_ms) == (12, 0, -42.0)


def test_um_clique_que_nao_saiu_nao_estraga_os_vizinhos() -> None:
    measure = measure_on_clicks(ON[:4] + ON[5:], [c + 42 for c in ON])
    assert (measure.asked, measure.taps, measure.off_beat) == (11, 11, 1)
    assert (measure.constant_ms, measure.spread_ms) == (-42.0, 0.0)


def test_sem_nenhum_clique_nao_ha_o_que_medir() -> None:
    assert measure_on_clicks([], [T0]).constant_ms is None


def test_a_constante_medida_poe_a_batida_na_nota() -> None:
    measure = measure_on_clicks(ON, [c + 42 for c in ON])
    synced = ClockSync(measure.constant_ms).drum(T0, [T0 + b + 42 for b in BEATS], [])
    assert synced.times == BEATS


# Microfone: no meio de cada dois cliques.
INTERVAL = 1714.0
CLICKS = [T0 + i * INTERVAL for i in range(13)]
MIDDLES = [c + INTERVAL / 2 for c in CLICKS[:-1]]


@pytest.mark.parametrize("delay", [42.0, 0.0, 61.0, 550.0, -100.0])
def test_entre_os_cliques_mede_o_atraso_da_batida(delay: float) -> None:
    """550 ms é o maior já visto no microfone do celular."""
    hits = [m + delay + h for m, h in zip(MIDDLES, HAND, strict=True)]
    measure = measure_between_clicks(CLICKS, hits)

    assert (measure.asked, measure.taps, measure.off_beat) == (12, 12, 0)
    assert measure.constant_ms == -delay
    assert measure.spread_ms == 5.1


@pytest.mark.parametrize("delay", [0.0, 42.0, 550.0])
def test_no_microfone_bater_junto_com_o_clique_nao_vira_um_atraso_enorme(delay: float) -> None:
    measure = measure_between_clicks(CLICKS, [c + delay for c in CLICKS])
    assert (measure.taps, measure.off_beat, measure.constant_ms) == (0, 13, None)


# As duas rodadas usam a mesma conta: quando a pessoa devia bater, os cliques e a medida.
ROUNDS = pytest.mark.parametrize(
    ("measure_round", "clicks", "asked", "interval"),
    [(measure_on_clicks, ON, ON, BEAT), (measure_between_clicks, CLICKS, MIDDLES, INTERVAL)],
)
MeasureRound = Callable[[list[float], list[float]], CalibrationMeasure]


@ROUNDS
def test_calibracao_aguenta_repique_batida_solta_e_espaco_vazio(
    measure_round: MeasureRound, clicks: list[float], asked: list[float], interval: float
) -> None:
    hits = [t + 42 for t in asked[2:]]
    # O repique da baqueta em três batidas, e uma batida a meio caminho.
    hits += [t + 42 + 90 for t in asked[4:7]] + [asked[6] + interval / 2 + 42]
    measure = measure_round(clicks, hits)

    assert (measure.taps, measure.off_beat) == (10, 1)
    assert (measure.constant_ms, measure.spread_ms) == (-42.0, 0.0)


@ROUNDS
@pytest.mark.parametrize("taps", [0, 1, CALIB_MIN_TAPS - 1])
def test_calibracao_com_batidas_de_menos_nao_tem_constante(
    measure_round: MeasureRound,
    clicks: list[float],
    asked: list[float],
    interval: float,
    taps: int,
) -> None:
    measure = measure_round(clicks, [t + 42 for t in asked[:taps]])
    assert (measure.taps, measure.constant_ms, measure.spread_ms) == (taps, None, None)


@ROUNDS
def test_calibracao_com_o_minimo_de_batidas(
    measure_round: MeasureRound, clicks: list[float], asked: list[float], interval: float
) -> None:
    measure = measure_round(clicks, [t + 42 for t in asked[:CALIB_MIN_TAPS]])
    assert measure.constant_ms == -42.0


# ---------------------------------------------------------------------------- força


@pytest.mark.parametrize(
    ("level_db", "force"), [(-20.0, 0.47), (-15.0, 0.67), (-60.0, 0.01), (0.0, 1.0)]
)
def test_forca_pelo_volume(level_db: float, force: float) -> None:
    """Os mesmos valores que o celular calculava antes da #333, com o toque em -20 dB."""
    assert estimated_force(level_db, -20.0) == force
