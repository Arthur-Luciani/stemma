"""O ClockSync (issue #328, ADR 0040), com brutos simulados nas duas saídas."""

import pytest

from app.domain.practice.clock_sync import (
    ClockReading,
    ClockSync,
    MicArrival,
    PlayedSound,
    output_delay_ms,
)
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


# ---------------------------------------------------------------------------- força


@pytest.mark.parametrize(
    ("level_db", "force"), [(-20.0, 0.47), (-15.0, 0.67), (-60.0, 0.01), (0.0, 1.0)]
)
def test_forca_pelo_volume(level_db: float, force: float) -> None:
    """Os valores do `estimatedForce` do celular, com o toque em -20 dB."""
    assert estimated_force(level_db, -20.0) == force
