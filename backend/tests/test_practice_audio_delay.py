"""Som por Bluetooth: o atraso calculado pelas batidas (adendo de 19/12 da ADR 0039).

As sequências sintéticas reproduzem o que foi medido no celular do Arthur com o som indo por
Bluetooth para a TD-07: o atraso anda dentro da tentativa (de ~70 a ~200 ms e volta a ~110) e
muda de uma tentativa para outra, enquanto a calibração descontou um número só.
"""

import random

from app.domain.practice.align import Batida
from app.domain.practice.analysis import Resultado, analisar
from app.domain.practice.constants import AudioOutput
from app.domain.practice.grid import grade_esperada
from app.domain.rudiments import RUDIMENTS, Rudimento

PARADIDDLE = RUDIMENTS[15]
FLAM = RUDIMENTS[19]
BPM = 80
BARS = 8
FULL = 1e9
# O que a calibração descontou (ms).
LATENCIA = 140.0


def deriva(t: float, total: float, a: float = 70.0, b: float = 200.0, c: float = 110.0) -> float:
    """O atraso do som em `t` (ms): de `a` a `b` na primeira metade, de `b` a `c` na segunda."""
    meio = total / 2
    if t <= meio:
        return a + (b - a) * t / meio
    return b + (c - b) * (t - meio) / meio


def toca(
    rud: Rudimento = PARADIDDLE,
    *,
    saida: AudioOutput,
    atraso: float | None = None,
    desloc: float = 0.0,
    humano_ms: float = 10.0,
    semente: int = 1,
) -> Resultado:
    """Uma tentativa com a mão variando `humano_ms` e o som atrasando pela deriva (+ `desloc`),
    menos a latência da calibração. `atraso` fixo troca a deriva por um número só."""
    rng = random.Random(semente)
    esperadas = grade_esperada(rud, BPM, BARS, FULL)
    total = esperadas[-1].t
    batidas: list[Batida] = []
    for e in esperadas:
        som = atraso if atraso is not None else deriva(e.t, total) + desloc
        t = e.t + som - LATENCIA + rng.gauss(0, humano_ms)
        batidas.append(Batida(t=t, forca=0.9 if e.acento else 0.4, peca="caixa"))
        for g in range(e.enfeite):
            batidas.append(Batida(t=t - 25 - 8 * g, forca=0.2))
    return analisar(rud, BPM, BARS, FULL, batidas, "midi", saida=saida, latencia_ms=LATENCIA)


def test_deriva_dentro_da_tentativa_volta_a_medir_a_mao() -> None:
    antes = toca(saida="speaker")
    depois = toca(saida="bluetooth")

    # Pela calibração só, a deriva joga a maior parte das notas para fora de ±25 ms.
    assert antes.tentativa.pct_no_tempo < 50
    # Em volta do atraso calculado, sobra a mão (±10 ms): quase tudo dentro.
    assert depois.tentativa.pct_no_tempo >= 90
    assert depois.tentativa.firmeza_ms is not None and depois.tentativa.firmeza_ms < 13
    assert depois.som.saida == "bluetooth"
    assert depois.som.atraso_min_ms is not None and depois.som.atraso_max_ms is not None
    # O atraso mostrado acompanha a deriva (70 → 200 ms), com a borda da janela de 2 compassos.
    assert 60 <= depois.som.atraso_min_ms <= 110
    assert 170 <= depois.som.atraso_max_ms <= 210


def test_deslocamento_entre_tentativas_nao_pesa() -> None:
    for desloc in (-27.0, 27.0):
        antes = toca(saida="speaker", atraso=LATENCIA + desloc, semente=3)
        depois = toca(saida="bluetooth", atraso=LATENCIA + desloc, semente=3)

        assert antes.tentativa.pct_no_tempo < 75
        assert depois.tentativa.pct_no_tempo >= 90
        assert depois.som.atraso_ms is not None
        assert abs(depois.som.atraso_ms - (LATENCIA + desloc)) < 5


def test_com_bluetooth_nao_diz_adiantado_nem_atrasado() -> None:
    antes = toca(saida="speaker", atraso=LATENCIA + 40, humano_ms=4)
    depois = toca(saida="bluetooth", atraso=LATENCIA + 40, humano_ms=4)

    assert antes.fatos.tempo.lado == "behind"
    assert antes.fatos.tempo.codigo == "behind"
    assert depois.fatos.tempo.lado == "on_click"
    assert depois.fatos.tempo.codigo in ("on_click", "loose")
    assert all(m.porque not in ("ahead", "behind") for m in depois.fatos.motivo)


def test_alto_falante_continua_igual() -> None:
    padrao = toca(saida="speaker", semente=7)
    assert padrao.som.saida == "speaker"
    assert padrao.som.atraso_ms is None


def test_flam_com_deriva_ainda_acha_os_enfeites() -> None:
    depois = toca(FLAM, saida="bluetooth")

    assert depois.tentativa.pct_no_tempo >= 90
    assert depois.tentativa.enfeites_achados == depois.tentativa.enfeites_pedidos


def test_numeros_antes_e_depois_nas_sementes() -> None:
    """Média de 20 tentativas com a deriva e o deslocamento entre elas (±27 ms)."""
    antes: list[float] = []
    depois: list[float] = []
    rng = random.Random(42)
    for s in range(20):
        desloc = rng.uniform(-27, 27)
        antes.append(toca(saida="speaker", desloc=desloc, semente=s).tentativa.pct_no_tempo)
        depois.append(toca(saida="bluetooth", desloc=desloc, semente=s).tentativa.pct_no_tempo)
    assert sum(antes) / 20 < 50
    assert sum(depois) / 20 >= 90


def _uma_casa_depois(
    saida: AudioOutput, *, atraso: float, preparo: bool, acento_certo: bool = True
) -> Resultado:
    """Single Paradiddle a 60 BPM (semicolcheias a 250 ms), com as batidas chegando `atraso` ms
    depois do que a calibração previa: mais de meia casa, cada uma cairia na nota seguinte."""
    rng = random.Random(5)
    bpm, bars = 60, 4
    esperadas = grade_esperada(PARADIDDLE, bpm, bars, FULL)
    total = esperadas[-1].t
    compasso = 4 * 60000.0 / bpm
    sequencia = [(e.t, e) for e in esperadas]
    if preparo:
        # Tocando junto com o rudimento do compasso de contagem (#310).
        sequencia = [(e.t - compasso, e) for e in grade_esperada(PARADIDDLE, bpm, 1, FULL)] + (
            sequencia
        )
    batidas: list[Batida] = []
    for t, e in sequencia:
        forte = e.acento if acento_certo else not e.acento
        som = atraso + 40 * (t / total)
        batidas.append(Batida(t=t + som + rng.gauss(0, 10), forca=0.9 if forte else 0.4))
    return analisar(PARADIDDLE, bpm, bars, FULL, batidas, "midi", saida=saida, latencia_ms=100)


def test_atraso_de_mais_de_meia_casa_nao_joga_os_acentos_na_nota_seguinte() -> None:
    for atraso in (140.0, 200.0, 250.0):
        for preparo in (True, False):
            r = _uma_casa_depois("bluetooth", atraso=atraso, preparo=preparo)

            assert r.som.casas == 1
            assert r.tentativa.acentos_fortes == r.tentativa.acentos == 16
            assert r.tentativa.pct_no_tempo >= 90
            # O atraso mostrado é o de verdade: a calibração (100 ms), mais o que chegou depois
            # (com a casa puxada incluída), mais a metade da deriva de 40 ms.
            assert r.som.atraso_ms is not None
            assert abs(r.som.atraso_ms - (100 + atraso + 20)) < 30
            assert all(m.codigo != "weak_accents" for m in r.fatos.motivo)


def test_acento_certo_nao_mexe_no_encaixe() -> None:
    r = _uma_casa_depois("bluetooth", atraso=60.0, preparo=True)
    assert r.som.casas == 0
    assert r.tentativa.acentos_fortes == 16


def test_no_alto_falante_o_encaixe_corrigido_fica_no_resultado() -> None:
    r = _uma_casa_depois("speaker", atraso=250.0, preparo=True)
    assert r.som.casas == 1
    assert r.tentativa.acentos_fortes == 16


def test_sem_acentos_nao_ha_como_desempatar() -> None:
    # Single Stroke Roll: sem acento, o encaixe fica o de sempre.
    rng = random.Random(2)
    rud = RUDIMENTS[0]
    batidas = [
        Batida(t=e.t + 250 + rng.gauss(0, 8), forca=0.5) for e in grade_esperada(rud, 60, 4, FULL)
    ]
    r = analisar(rud, 60, 4, FULL, batidas, "midi", saida="bluetooth", latencia_ms=100)
    assert r.som.casas == 0
