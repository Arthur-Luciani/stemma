"""Análise da tentativa com batidas sintéticas (issue #295, ADR 0039)."""

from collections.abc import Callable

import pytest

from app.domain.practice.align import Batida
from app.domain.practice.analysis import Resultado, analisar
from app.domain.practice.constants import Entrada
from app.domain.practice.grid import Esperada, grade_esperada
from app.domain.rudiments import RUDIMENTS, Rudimento

PARADIDDLE = RUDIMENTS[15]
FLAM = RUDIMENTS[19]
SINGLE = RUDIMENTS[0]
BOUNCE = RUDIMENTS[3]
BPM = 80
BARS = 4
FULL = 1e9


def _forca_certa(e: Esperada) -> float:
    return 0.9 if e.acento else 0.4


def toca(
    rud: Rudimento = PARADIDDLE,
    *,
    bpm: int = BPM,
    bars: int = BARS,
    desvio: Callable[[Esperada], float] = lambda e: 0.0,
    forca: Callable[[Esperada], float | None] = _forca_certa,
    pula: Callable[[Esperada], bool] = lambda e: False,
    enfeite_ms: float | None = 25.0,
    extras: list[Batida] | None = None,
    entrada: Entrada = "midi",
    tocado_ms: float = FULL,
) -> Resultado:
    batidas: list[Batida] = []
    for e in grade_esperada(rud, bpm, bars, tocado_ms):
        if pula(e):
            continue
        t = e.t + desvio(e)
        f = forca(e)
        batidas.append(Batida(t=t, forca=f, peca="caixa" if f is not None else None))
        if e.enfeite and enfeite_ms is not None:
            for g in range(e.enfeite):
                batidas.append(Batida(t=t - enfeite_ms - 8 * g, forca=None if f is None else 0.2))
    batidas.extend(extras or [])
    return analisar(rud, bpm, bars, tocado_ms, batidas, entrada)


def test_grade_esperada_do_paradiddle() -> None:
    esp = grade_esperada(PARADIDDLE, BPM, BARS, FULL)

    assert len(esp) == 64  # 4 compassos de 4 tempos, 4 semicolcheias cada
    assert [e.t for e in esp[:3]] == [0.0, 187.5, 375.0]
    assert esp[16].compasso == 2 and esp[16].tempo == 1
    assert esp[-1].compasso == 4 and esp[-1].tempo == 4
    assert esp[3].indice == 3 and esp[3].mao == "R"


def test_ciclo_que_nao_fecha_no_compasso_para_no_fim_do_ultimo() -> None:
    # Seventeen Stroke Roll: ciclo de 6 tempos; em 1 compasso (4 tempos) o ciclo fica pela metade.
    seventeen = next(r for r in RUDIMENTS if r.nome == "Seventeen Stroke Roll")
    esp = grade_esperada(seventeen, BPM, 1, FULL)

    assert esp and all(e.t < 4 * 750 for e in esp)
    assert len(esp) == sum(1 for n in seventeen.notas if n.pos < 4 * seventeen.grade)
    assert len(esp) < len(seventeen.notas)


def test_tentativa_perfeita_fica_limpa() -> None:
    r = toca()
    t = r.tentativa

    assert (t.notas, t.batidas, t.faltas, t.extras) == (64, 64, 0, 0)
    assert t.pct_no_tempo == 100.0
    assert t.acentos == 16 and t.acentos_fortes == 16 and t.fortes_fora == 0
    assert t.limpa
    assert r.fatos.tempo.codigo == "on_click"
    assert r.fatos.dinamica.codigo == "all"
    assert r.fatos.maos.escapa is None
    assert r.fatos.notas.compassos_com_erro == []
    assert r.fatos.motivo == []
    assert r.medido.forca == "medido" and r.medido.onde_bateu
    assert [c.tempo_ok and c.forca_ok for c in r.compassos] == [True] * 4


def test_adiantada_sai_do_clique_e_o_motivo_diz_quanto() -> None:
    r = toca(desvio=lambda e: -30.0)
    t = r.tentativa

    assert t.pct_no_tempo == 0.0
    assert t.media_ms == -30.0 and t.mediana_ms == -30.0
    assert not t.limpa
    assert r.fatos.tempo.codigo == "ahead"
    [motivo] = r.fatos.motivo
    assert (motivo.codigo, motivo.faltou_pct, motivo.porque, motivo.ms) == (
        "time",
        90,
        "ahead",
        30.0,
    )


def test_pouco_adiantada_continua_limpa() -> None:
    r = toca(desvio=lambda e: -20.0)

    assert r.tentativa.limpa
    assert r.fatos.tempo.codigo == "ahead"  # o selo aponta, mas o critério passa


def test_acelerando_mostra_a_aceleracao_em_quartos() -> None:
    # Começa 15 ms atrasado e termina 30 ms adiantado.
    r = toca(desvio=lambda e: 15.0 - e.k * 45.0 / 63)
    t = r.tentativa

    q = t.quartos_ms
    assert q[0] is not None and q[3] is not None and q[0] > q[3]
    assert t.aceleracao_ms is not None and t.aceleracao_ms < -8
    assert r.fatos.tempo.codigo == "rushed_end"
    assert not t.limpa
    assert r.fatos.motivo[0].porque == "rushed"


def test_acento_fraco_derruba_a_limpa() -> None:
    fraco = {0}  # o primeiro acento do ciclo, só na primeira repetição

    def forca(e: Esperada) -> float:
        if e.acento and e.k in fraco:
            return 0.5
        return _forca_certa(e)

    r = toca(forca=forca)

    assert r.tentativa.pct_no_tempo == 100.0
    assert r.tentativa.acentos_fortes == 15
    assert not r.tentativa.limpa
    assert r.fatos.dinamica.codigo == "weak" and r.fatos.dinamica.fracos == 1
    assert [m.codigo for m in r.fatos.motivo] == ["weak_accents"]
    assert (r.fatos.motivo[0].quantos, r.fatos.motivo[0].de) == (1, 16)
    assert r.compassos[0].forca_ok is False and r.compassos[1].forca_ok is True
    assert r.fatos.notas.compassos_com_erro == [1]
    assert r.notas[0].acento and r.notas[0].forte is False


def test_forca_no_limiar_de_0_66_e_forte() -> None:
    r = toca(forca=lambda e: 84 / 127 if e.acento else 83 / 127)

    assert r.tentativa.acentos_fortes == 16 and r.tentativa.fortes_fora == 0
    assert r.tentativa.limpa


def test_forte_fora_do_lugar_derruba_a_limpa() -> None:
    r = toca(forca=lambda e: 0.9 if e.acento or e.k == 21 else 0.4)

    assert r.tentativa.fortes_fora == 1
    assert not r.tentativa.limpa
    assert r.fatos.dinamica.codigo == "extra_strong"
    assert [(m.codigo, m.quantos) for m in r.fatos.motivo] == [("strong_misplaced", 1)]
    assert r.fatos.notas.compassos_com_erro == [2]


def test_falta_conta_como_fora_do_tempo() -> None:
    r = toca(pula=lambda e: e.k in (5, 6, 7, 40, 41, 42, 43))
    t = r.tentativa

    assert t.faltas == 7 and t.batidas == 57
    assert t.pct_no_tempo == round(57 / 64 * 100, 1)
    assert not t.limpa
    assert r.notas[5].desvio_ms is None and not r.notas[5].no_tempo
    assert r.fatos.motivo[0].porque == "missed" and r.fatos.motivo[0].quantos == 7
    assert r.fatos.notas.compassos_com_erro == [1, 3]
    pos = r.posicoes[5]
    assert pos.faltas == 1 and pos.batidas == 7


def test_uma_falta_so_ainda_fica_limpa() -> None:
    r = toca(pula=lambda e: e.k == 10)

    assert r.tentativa.faltas == 1
    assert r.tentativa.limpa


def test_batida_a_mais_e_contada_sem_tomar_o_lugar_da_nota() -> None:
    # Uma batida extra entre duas semicolcheias, mais perto do meio do que de qualquer nota.
    r = toca(extras=[Batida(t=187.5 * 10 + 90.0, forca=0.3), Batida(t=187.5 * 30 + 5.0)])
    t = r.tentativa

    assert t.extras == 2 and t.batidas == 64 and t.faltas == 0
    assert t.pct_no_tempo == 100.0
    assert t.limpa  # batida a mais não entra no critério
    assert [x.compasso for x in r.extras] == [1, 2]


def test_contagem_e_depois_do_fim_ficam_de_fora() -> None:
    r = toca(extras=[Batida(t=-750.0), Batida(t=-1500.0), Batida(t=4 * 3000 + 400.0)])

    assert r.tentativa.extras == 0


def test_flam_acha_o_enfeite_e_mede_a_distancia() -> None:
    r = toca(FLAM)
    t = r.tentativa

    assert t.notas == 16 and t.faltas == 0 and t.extras == 0
    assert t.enfeites_pedidos == 16 and t.enfeites_achados == 16 and t.enfeites_chapados == 0
    assert t.enfeite_medio_ms == 25.0
    assert t.pct_no_tempo == 100.0  # o tempo que conta é o da principal
    assert r.notas[0].enfeite is not None and r.notas[0].enfeite.distancia_ms == 25.0
    assert t.limpa  # o Flam não tem acento na folha da PAS


def test_flam_atrasado_nao_troca_a_principal_pelo_enfeite() -> None:
    # A principal 20 ms atrasada e o enfeite 4 ms adiantado: o enfeite está mais perto do clique,
    # mas a principal é a segunda batida.
    r = toca(FLAM, desvio=lambda e: 20.0, enfeite_ms=24.0)

    assert r.notas[0].desvio_ms == 20.0
    assert r.tentativa.enfeites_achados == 16 and r.tentativa.extras == 0


def test_flam_aberto_mede_a_distancia_e_passa_de_60_ms_vira_extra() -> None:
    aberto = toca(FLAM, enfeite_ms=55.0)
    assert aberto.tentativa.enfeites_achados == 16
    assert aberto.tentativa.enfeite_medio_ms == 55.0

    largo = toca(FLAM, enfeite_ms=80.0)
    assert largo.tentativa.enfeites_achados == 0
    assert largo.tentativa.extras == 16
    assert largo.tentativa.pct_no_tempo == 100.0


def test_flam_chapado_e_sem_enfeite() -> None:
    chapado = toca(FLAM, enfeite_ms=2.0)
    assert chapado.tentativa.enfeites_achados == 16
    assert chapado.tentativa.enfeites_chapados == 16
    assert chapado.notas[0].enfeite is not None and chapado.notas[0].enfeite.chapado
    assert chapado.tentativa.extras == 0

    sem = toca(FLAM, enfeite_ms=None)
    assert sem.tentativa.enfeites_achados == 0
    assert sem.tentativa.enfeite_medio_ms is None
    assert sem.notas[0].enfeite is not None and sem.notas[0].enfeite.achados == 0
    assert sem.tentativa.pct_no_tempo == 100.0


def test_drag_acha_as_duas_notas_do_enfeite() -> None:
    drag = next(r for r in RUDIMENTS if r.nome == "Drag")
    r = toca(drag, enfeite_ms=20.0)

    assert r.tentativa.enfeites_achados == r.tentativa.enfeites_pedidos
    assert r.tentativa.extras == 0
    assert r.notas[0].enfeite is not None and r.notas[0].enfeite.distancia_ms == 28.0


def test_entrada_sem_forca_so_o_tempo_decide() -> None:
    r = toca(forca=lambda e: None, entrada="microfone")
    t = r.tentativa

    assert r.medido.forca is None and not r.medido.onde_bateu
    assert t.acentos_fortes is None and t.fortes_fora is None and t.contraste is None
    assert r.notas[0].forca is None and r.notas[0].forte is None
    assert all(c.forca_ok is None for c in r.compassos)
    assert r.fatos.dinamica.codigo == "not_measured"
    assert t.limpa


def test_microfone_com_volume_estima_a_forca() -> None:
    r = toca(entrada="microfone", forca=lambda e: 0.4)

    assert r.medido.forca == "estimado"
    assert r.tentativa.acentos_fortes == 0
    assert not r.tentativa.limpa


def test_nota_que_escapa_e_esquerda_contra_direita() -> None:
    # A 4ª nota do ciclo (o segundo R do RR) chega 15 ms atrasada em todas as repetições.
    r = toca(desvio=lambda e: 15.0 if e.indice == 3 else 0.0)

    assert r.fatos.maos.escapa is not None
    assert (r.fatos.maos.escapa.indice, r.fatos.maos.escapa.mao) == (3, "R")
    assert r.fatos.maos.escapa.desvio_medio_ms == 15.0
    assert r.tentativa.direita.media_ms is not None and r.tentativa.direita.media_ms > 0
    assert r.tentativa.esquerda.media_ms == 0.0
    assert r.posicoes[3].escaparam == 0  # 15 ms ainda está no tempo


def test_motivo_pela_nota_que_escapa() -> None:
    # Metade das notas da posição 6 (L) escapam 30 ms adiantadas: 7 de 64 fora, 89% no tempo.
    def desvio(e: Esperada) -> float:
        if e.indice == 6 and e.ciclo < 7:
            return -30.0
        return 0.0

    r = toca(desvio=desvio)

    assert r.tentativa.no_tempo == 57
    [motivo] = r.fatos.motivo
    assert motivo.porque == "note"
    assert (motivo.indice, motivo.mao) == (6, "L")
    assert motivo.ms is not None and motivo.ms < -9
    assert motivo.faltou_pct == 1


def test_porcentagem_arredonda_como_o_prototipo() -> None:
    # 179 de 200 no tempo é 89,5%, que arredonda para 90%.
    single = SINGLE
    esp = grade_esperada(single, BPM, 1, FULL)
    assert len(esp) == 16
    r = toca(single, bars=12, desvio=lambda e: 30.0 if e.k % 10 == 0 and e.k < 192 else 0.0)
    assert r.tentativa.notas == 192
    assert r.tentativa.pct_no_tempo == pytest.approx(89.6)
    assert r.tentativa.limpa


def test_rudimento_sem_acento_tocado_forte_tem_fortes_fora() -> None:
    r = toca(SINGLE, forca=lambda e: 0.9)

    assert r.tentativa.acentos == 0
    assert r.tentativa.fortes_fora == 64
    assert r.fatos.dinamica.codigo == "extra_strong"
    assert not r.tentativa.limpa


def test_rudimento_sem_acento_fica_sem_acentos() -> None:
    r = toca(SINGLE)

    assert r.fatos.dinamica.codigo == "no_accents"
    assert r.tentativa.limpa


def test_rebotes_do_rufo_nao_sao_batidas_a_mais() -> None:
    rebotes = [
        Batida(t=e.t + d, forca=0.3)
        for e in grade_esperada(BOUNCE, BPM, BARS, FULL)
        for d in (40.0, 70.0)
    ]
    r = toca(BOUNCE, extras=rebotes)

    assert r.tentativa.extras == 0
    assert r.tentativa.pct_no_tempo == 100.0


def test_parar_no_meio_mede_so_o_que_passou() -> None:
    # Parou no meio do 2º compasso: 24 semicolcheias (0 a 23) passaram.
    r = toca(tocado_ms=187.5 * 23)

    assert r.tentativa.notas == 24
    assert [c.compasso for c in r.compassos] == [1, 2]
    assert r.tentativa.limpa


def test_rotulos_das_abas_do_resultado() -> None:
    # #296: a tela recebe o código do rótulo, sem repetir os limiares.
    limpa = toca()
    assert (limpa.fatos.tempo.lado, limpa.fatos.tempo.firmeza, limpa.fatos.tempo.fim) == (
        "on_click",
        "firm",
        "same",
    )
    assert limpa.fatos.maos.lados == "same"
    assert limpa.fatos.maos.niveis == ["ok"] * len(PARADIDDLE.notas)
    assert limpa.fatos.dinamica.fracas == "even"
    assert limpa.posicoes[0].fortes == 8 and limpa.posicoes[1].fortes == 0
    assert limpa.posicoes[0].forca_dp == 0.0

    adiantada = toca(desvio=lambda e: -12.0 if e.mao == "L" else 0.0)
    assert adiantada.fatos.tempo.lado == "ahead"
    assert adiantada.fatos.maos.lados == "left_early"
    assert adiantada.fatos.maos.niveis[1] == "loose"

    escapa = toca(desvio=lambda e: 20.0 if e.indice == 3 else 0.0)
    assert escapa.fatos.maos.niveis[3] == "escapes"

    acelerou = toca(desvio=lambda e: 15.0 - e.k * 45.0 / 63)
    assert acelerou.fatos.tempo.fim == "rushed"


def test_firmeza_e_notas_fracas_que_variam() -> None:
    # Desvios alternando ±12 ms: firmeza de 12 ms, "ainda solto".
    solto = toca(desvio=lambda e: 12.0 if e.k % 2 else -12.0)
    assert solto.fatos.tempo.firmeza == "loose"
    espalhado = toca(desvio=lambda e: 20.0 if e.k % 2 else -20.0)
    assert espalhado.fatos.tempo.firmeza == "spread"

    variam = toca(forca=lambda e: 0.9 if e.acento else (0.25 if e.k % 2 else 0.55))
    assert variam.fatos.dinamica.fracas == "uneven"


def test_sem_forca_os_rotulos_de_forca_ficam_vazios() -> None:
    r = toca(forca=lambda e: None)

    assert r.fatos.dinamica.fracas is None
    assert all(p.fortes is None and p.forca_dp is None for p in r.posicoes)
