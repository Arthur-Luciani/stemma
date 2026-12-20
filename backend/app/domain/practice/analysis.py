"""O resultado da tentativa em quatro níveis, do mais fino ao veredito (ADR 0039, "Análise no PC").

Só avalia o que a porta mediu: sem força, os campos de força ficam `None` e só o tempo decide se
a tentativa ficou limpa. A mão é sempre a que a sequência pede. As frases ficam no front: aqui
saem fatos com código e números (os selos das abas e o motivo de não ficar limpa).
"""

import bisect
import math
import statistics
from dataclasses import dataclass, field
from typing import Literal

from app.domain.practice.align import Batida, Casamento, alinhar
from app.domain.practice.audio_delay import AtrasoDoSom, centrar_pelo_som
from app.domain.practice.constants import (
    CENTER_MS,
    CLEAN_PCT,
    DRIFT_MS,
    ESCAPES_MS,
    FIRM_SD_MS,
    GRACE_FLAT_MS,
    GRACE_MAX_MS,
    HANDS_SAME_MS,
    LOOSE_SD_MS,
    ON_TIME_MS,
    REASON_NOTE_MS,
    REASON_TENDENCY_MS,
    SHIFT_MAX_SLOTS,
    SHIFT_MIN_CONTRAST,
    SHIFT_MIN_MATCHED,
    SOFT_EVEN,
    SOFT_SOME,
    STRONG,
    WORST_NOTE_MS,
    AudioOutput,
    Entrada,
)
from app.domain.practice.grid import Esperada, grade_esperada, slot_ms
from app.domain.rudiments import Mao, Rudimento

# ---------------------------------------------------------------------------- códigos

# O selo da aba Tempo ("Ficou no clique?").
CodigoTempo = Literal["on_click", "rushed_end", "dragged_end", "ahead", "behind", "loose"]
# O selo da aba Dinâmica ("Os acentos saíram?").
CodigoDinamica = Literal["not_measured", "no_accents", "all", "weak", "extra_strong"]
CodigoMotivo = Literal["time", "weak_accents", "strong_misplaced"]
# Por que faltou porcentagem no tempo.
Porque = Literal["missed", "rushed", "dragged", "ahead", "behind", "note", "spread"]
ForcaMedida = Literal["medido", "estimado"]
# Os rótulos das abas do resultado (#296), na ordem em que o protótipo os diz.
# Tempo, "Em média": no clique (até 5 ms), adiantado ou atrasado.
CodigoLado = Literal["on_click", "ahead", "behind"]
# Tempo, "Batida a batida": firme (até ±10 ms), ainda solto (até ±15 ms) ou espalhado.
CodigoFirmeza = Literal["firm", "loose", "spread"]
# Tempo, "Do começo ao fim": não mudou, acelerou ou atrasou (8 ms ou mais).
CodigoFim = Literal["same", "rushed", "dragged"]
# Mãos, "Direita e esquerda": iguais (menos de 6 ms) ou a esquerda depois/antes.
CodigoLados = Literal["same", "left_late", "left_early"]
# Mãos, cada nota da sequência: ok, solta (mais de 8 ms de média) ou escapa (mais de 15 ms).
NivelNota = Literal["ok", "loose", "escapes"]
# Dinâmica, as notas fracas: iguais, variam pouco ou variam muito.
CodigoFracas = Literal["even", "some", "uneven"]

# ---------------------------------------------------------------------------- níveis


@dataclass(frozen=True, slots=True)
class EnfeiteNota:
    pedidos: int
    achados: int
    # Da primeira batida do enfeite até a principal, em ms; `None` sem enfeite achado.
    distancia_ms: float | None
    # As duas caíram juntas (menos de 5 ms).
    chapado: bool


@dataclass(frozen=True, slots=True)
class NotaResultado:
    k: int
    compasso: int
    tempo: int
    indice: int
    pos: int
    mao: Mao
    acento: bool
    # ms da batida menos o esperado (negativo = adiantada); `None` = falta.
    desvio_ms: float | None
    no_tempo: bool
    forca: float | None
    forte: bool | None
    peca: str | None
    zona: str | None
    enfeite: EnfeiteNota | None


@dataclass(frozen=True, slots=True)
class PosicaoResultado:
    """Uma nota da sequência ("a 4ª, o L"), somada em todos os ciclos."""

    indice: int
    pos: int
    mao: Mao
    acento: bool
    notas: int
    batidas: int
    faltas: int
    desvio_medio_ms: float | None
    # Batidas a mais de 25 ms do clique.
    escaparam: int
    forca_media: float | None
    # Desvio padrão da força (o traço "quanto variou" da aba Dinâmica) e quantas saíram fortes;
    # `None` sem força medida.
    forca_dp: float | None = None
    fortes: int | None = None


@dataclass(frozen=True, slots=True)
class CompassoResultado:
    compasso: int
    notas: int
    no_tempo: int
    pct_no_tempo: float
    # Nenhuma nota a mais de 25 ms e nenhuma falta.
    tempo_ok: bool
    # Todos os acentos fortes e nenhuma forte fora do lugar; `None` sem força medida.
    forca_ok: bool | None


@dataclass(frozen=True, slots=True)
class MaoResultado:
    notas: int
    batidas: int
    media_ms: float | None
    firmeza_ms: float | None
    pct_no_tempo: float


@dataclass(frozen=True, slots=True)
class TentativaResultado:
    notas: int
    batidas: int
    faltas: int
    extras: int
    no_tempo: int
    pct_no_tempo: float
    # Tendência: média (o "Em média" do protótipo) e mediana dos desvios.
    media_ms: float | None
    mediana_ms: float | None
    # Firmeza: desvio padrão dos desvios (±ms).
    firmeza_ms: float | None
    # Desvio médio de cada quarto da tentativa, pela ordem das notas.
    quartos_ms: list[float | None]
    # Fim contra começo (último quarto menos o primeiro): negativo = acelerou.
    aceleracao_ms: float | None
    direita: MaoResultado
    esquerda: MaoResultado
    # Esquerda menos direita: positivo = a esquerda chega depois.
    esquerda_menos_direita_ms: float | None
    acentos: int
    acentos_fortes: int | None
    fortes_fora: int | None
    # Força média dos acentos sobre a das outras notas.
    contraste: float | None
    enfeites_pedidos: int
    enfeites_achados: int
    enfeites_chapados: int
    enfeite_medio_ms: float | None
    limpa: bool
    # O critério com que esta tentativa foi julgada (#296): a tela mostra "precisa 90%", a faixa
    # de ±25 ms e a linha do forte sem repetir as constantes.
    criterio_pct: int = CLEAN_PCT
    criterio_ms: float = ON_TIME_MS
    limiar_forte: float = STRONG


@dataclass(frozen=True, slots=True)
class Extra:
    """Batida que não casou com nota nenhuma."""

    t_ms: float
    compasso: int
    forca: float | None


@dataclass(frozen=True, slots=True)
class Medido:
    tempo: bool
    # "medido" (MIDI), "estimado" (microfone, pelo volume) ou `None` (nenhuma força chegou).
    forca: ForcaMedida | None
    onde_bateu: bool


# ---------------------------------------------------------------------------- fatos


@dataclass(frozen=True, slots=True)
class FatoTempo:
    codigo: CodigoTempo
    media_ms: float | None
    firmeza_ms: float | None
    aceleracao_ms: float | None
    lado: CodigoLado = "on_click"
    firmeza: CodigoFirmeza = "firm"
    fim: CodigoFim = "same"


@dataclass(frozen=True, slots=True)
class NotaQueEscapa:
    indice: int
    mao: Mao
    desvio_medio_ms: float


@dataclass(frozen=True, slots=True)
class FatoMaos:
    # Nenhuma nota passa de 8 ms em média: `None`.
    escapa: NotaQueEscapa | None
    esquerda_menos_direita_ms: float | None
    # `None` quando uma das mãos não bateu nenhuma vez.
    lados: CodigoLados | None = None
    # Uma por nota da sequência, na ordem do ciclo.
    niveis: list[NivelNota] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class FatoDinamica:
    codigo: CodigoDinamica
    acentos: int
    fracos: int
    fortes_fora: int
    # Como variou a força das notas sem acento; `None` sem força medida ou sem nota fraca.
    fracas: CodigoFracas | None = None


@dataclass(frozen=True, slots=True)
class FatoNotas:
    compassos_com_erro: list[int]


@dataclass(frozen=True, slots=True)
class Motivo:
    """Um motivo de não ficar limpa.

    - `time`: faltou `faltou_pct` no tempo, porque (`porque`): `missed` (`quantos` faltas),
      `rushed`/`dragged` (`ms` do começo ao fim), `ahead`/`behind` (`ms` no geral), `note` (a nota
      `indice`, mão `mao`, chega `ms` adiantada se negativo) ou `spread` (variou ±`ms`).
    - `weak_accents`: `quantos` de `de` acentos saíram fracos.
    - `strong_misplaced`: `quantos` notas fortes fora do lugar.
    """

    codigo: CodigoMotivo
    faltou_pct: int | None = None
    porque: Porque | None = None
    ms: float | None = None
    indice: int | None = None
    mao: Mao | None = None
    quantos: int | None = None
    de: int | None = None


@dataclass(frozen=True, slots=True)
class Fatos:
    tempo: FatoTempo
    maos: FatoMaos
    dinamica: FatoDinamica
    notas: FatoNotas
    motivo: list[Motivo] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class SomResultado:
    """Por onde o som saiu (adendo de 19/12 da ADR 0039).

    Com `bluetooth`, o tempo foi medido em volta do atraso calculado pelas batidas (regularidade):
    o "adiantado ou atrasado no geral" não é medido. `atraso_*` é o atraso das batidas em relação
    ao som agendado, latência da calibração incluída: a mediana e quanto andou na tentativa.
    """

    saida: AudioOutput = "speaker"
    atraso_ms: float | None = None
    atraso_min_ms: float | None = None
    atraso_max_ms: float | None = None
    # Casas da grade que as batidas foram puxadas para trás para os acentos caírem nas notas
    # acentuadas (positivo = chegaram depois): 0 quando o encaixe de sempre já servia.
    casas: int = 0


@dataclass(frozen=True, slots=True)
class Resultado:
    medido: Medido
    tentativa: TentativaResultado
    posicoes: list[PosicaoResultado]
    compassos: list[CompassoResultado]
    notas: list[NotaResultado]
    extras: list[Extra]
    fatos: Fatos
    som: SomResultado = field(default_factory=SomResultado)


# ---------------------------------------------------------------------------- cálculo


def notas_esperadas(rudimento: Rudimento, bpm: float, compassos: int, tocado_ms: float) -> int:
    return len(grade_esperada(rudimento, bpm, compassos, tocado_ms))


def analisar(
    rudimento: Rudimento,
    bpm: float,
    compassos: int,
    tocado_ms: float,
    batidas: list[Batida],
    entrada: Entrada,
    saida: AudioOutput = "speaker",
    latencia_ms: float | None = None,
) -> Resultado:
    """Analisa a tentativa. `batidas` em ms desde o primeiro tempo, já sem a latência.

    Com `saida="bluetooth"`, as batidas são centradas pelo atraso do som calculado nelas antes de
    casar com a grade (`centrar_pelo_som`); `latencia_ms` só entra no atraso mostrado.
    """
    esperadas = grade_esperada(rudimento, bpm, compassos, tocado_ms)
    slot = slot_ms(rudimento, bpm)
    meio = slot / 2
    bluetooth = saida == "bluetooth"
    todas = sorted(batidas, key=lambda b: b.t)
    casas, dentro, casamentos, atraso = _encaixe(esperadas, todas, meio, slot, bpm, bluetooth)
    som = SomResultado(saida=saida, casas=casas)
    if atraso is not None:
        base = (latencia_ms or 0.0) + casas * slot
        som = SomResultado(
            saida=saida,
            atraso_ms=round(base + atraso.mediana_ms, 1),
            atraso_min_ms=round(base + atraso.minimo_ms, 1),
            atraso_max_ms=round(base + atraso.maximo_ms, 1),
            casas=casas,
        )

    usadas: set[int] = set()
    for c in casamentos:
        if c.principal is not None:
            usadas.add(c.principal)
        usadas.update(c.enfeites)
    _rufos(esperadas, casamentos, dentro, meio, usadas)

    forca_medida = any(
        dentro[c.principal].forca is not None for c in casamentos if c.principal is not None
    )
    notas = [_nota(e, c, dentro, forca_medida) for e, c in zip(esperadas, casamentos, strict=True)]
    tempo_ms = 60000.0 / bpm
    extras = [
        Extra(
            t_ms=round(b.t, 1),
            compasso=max(1, int(b.t / tempo_ms // 4) + 1),
            forca=b.forca,
        )
        for i, b in enumerate(dentro)
        if i not in usadas
    ]
    tentativa = _tentativa(notas, len(extras), forca_medida)
    posicoes = _posicoes(rudimento, notas)
    compassos_res = _compassos(notas, forca_medida)
    medido = Medido(
        tempo=True,
        forca=None if not forca_medida else ("estimado" if entrada == "microfone" else "medido"),
        onde_bateu=any(n.peca is not None for n in notas),
    )
    fatos = _fatos(rudimento, notas, tentativa, posicoes, compassos_res, forca_medida, bluetooth)
    return Resultado(
        medido=medido,
        tentativa=tentativa,
        posicoes=posicoes,
        compassos=compassos_res,
        notas=notas,
        extras=extras,
        fatos=fatos,
        som=som,
    )


Encaixe = tuple[int, list[Batida], list[Casamento], AtrasoDoSom | None]


def _casar(
    esperadas: list[Esperada],
    todas: list[Batida],
    meio: float,
    bpm: float,
    bluetooth: bool,
) -> tuple[list[Batida], list[Casamento], AtrasoDoSom | None]:
    """Centra pelo som (com o Bluetooth), corta a janela da tentativa e casa com a grade."""
    atraso: AtrasoDoSom | None = None
    if bluetooth:
        todas, atraso = centrar_pelo_som(esperadas, todas, meio, bpm)
    # Fora da janela da tentativa (a contagem, o que chegou depois do fim) não conta nada.
    fim = (esperadas[-1].t if esperadas else 0.0) + meio
    dentro = [b for b in todas if -meio - GRACE_MAX_MS <= b.t <= fim]
    return dentro, alinhar(esperadas, dentro, meio), atraso


def _contraste(
    esperadas: list[Esperada], dentro: list[Batida], casamentos: list[Casamento]
) -> tuple[int, float | None]:
    """Notas com batida e a força média das acentuadas menos a das outras (`None` sem força ou
    sem os dois tipos de nota casados)."""
    acentos: list[float] = []
    outras: list[float] = []
    casadas = 0
    for e, c in zip(esperadas, casamentos, strict=True):
        if c.principal is None:
            continue
        casadas += 1
        f = dentro[c.principal].forca
        if f is not None:
            (acentos if e.acento else outras).append(f)
    if not acentos or not outras:
        return casadas, None
    return casadas, statistics.fmean(acentos) - statistics.fmean(outras)


def _encaixe(
    esperadas: list[Esperada],
    todas: list[Batida],
    meio: float,
    slot: float,
    bpm: float,
    bluetooth: bool,
) -> Encaixe:
    """Casa as batidas com a grade, desempatando o encaixe pelos acentos.

    Quando as batidas chegam mais de meia casa depois (ou antes) do que a calibração previa (o som
    pelo Bluetooth anda de 70 a 200 ms e mais; uma calibração feita em outra saída), cada uma casa
    com a nota vizinha e os acentos caem todos na nota errada. Com a força medida e um rudimento
    com acentos, só quando os toques fortes caem claramente mais nas notas sem acento
    (`SHIFT_MIN_CONTRAST` de contraste ao contrário), testa as batidas puxadas até
    `SHIFT_MAX_SLOTS` casas para cada lado e fica com o encaixe em que eles caem nas acentuadas, se
    ele ganhar de verdade (`SHIFT_MIN_CONTRAST` a mais) sem perder notas (`SHIFT_MIN_MATCHED` das
    casadas no de sempre). O resultado diz quantas casas (`som.casas`): no alto-falante, a tela
    pede para calibrar de novo, porque um acento sempre na nota seguinte também cabe aqui.
    """
    dentro, casamentos, atraso = _casar(esperadas, todas, meio, bpm, bluetooth)
    melhor: Encaixe = (0, dentro, casamentos, atraso)
    if not any(e.acento for e in esperadas) or not any(b.forca is not None for b in todas):
        return melhor
    casadas0, contraste0 = _contraste(esperadas, dentro, casamentos)
    if contraste0 is None or contraste0 > -SHIFT_MIN_CONTRAST:
        return melhor
    melhor_contraste = contraste0
    for casas in sorted(range(-SHIFT_MAX_SLOTS, SHIFT_MAX_SLOTS + 1), key=abs):
        if casas == 0:
            continue
        puxadas = [
            Batida(t=b.t - casas * slot, forca=b.forca, peca=b.peca, zona=b.zona) for b in todas
        ]
        d, c, a = _casar(esperadas, puxadas, meio, bpm, bluetooth)
        casadas, contraste = _contraste(esperadas, d, c)
        if (
            contraste is not None
            and casadas >= SHIFT_MIN_MATCHED * casadas0
            and contraste >= contraste0 + SHIFT_MIN_CONTRAST
            and contraste > melhor_contraste
        ):
            melhor = (casas, d, c, a)
            melhor_contraste = contraste
    return melhor


def _rufos(
    esperadas: list[Esperada],
    casamentos: list[Casamento],
    batidas: list[Batida],
    meio: float,
    usadas: set[int],
) -> None:
    """No rufo fechado conta a continuidade, não o número de batidas: os rebotes dentro da janela
    da nota não são batidas a mais."""
    ts = [b.t for b in batidas]
    for e, c in zip(esperadas, casamentos, strict=True):
        if not e.rufo or c.principal is None:
            continue
        i = bisect.bisect_left(ts, e.t - meio)
        while i < len(ts) and ts[i] <= e.t + meio:
            usadas.add(i)
            i += 1


def _nota(e: Esperada, c: Casamento, batidas: list[Batida], forca_medida: bool) -> NotaResultado:
    enfeite = None
    if e.enfeite:
        if c.principal is not None and c.enfeites:
            dist = batidas[c.principal].t - batidas[c.enfeites[0]].t
            enfeite = EnfeiteNota(
                pedidos=e.enfeite,
                achados=len(c.enfeites),
                distancia_ms=round(dist, 1),
                chapado=dist < GRACE_FLAT_MS,
            )
        else:
            enfeite = EnfeiteNota(pedidos=e.enfeite, achados=0, distancia_ms=None, chapado=False)
    b = batidas[c.principal] if c.principal is not None else None
    desvio = None if b is None else b.t - e.t
    forca = b.forca if b is not None else None
    forte: bool | None
    if not forca_medida:
        forte = None
    elif b is None:
        forte = False
    else:
        forte = forca is not None and forca >= STRONG
    return NotaResultado(
        k=e.k,
        compasso=e.compasso,
        tempo=e.tempo,
        indice=e.indice,
        pos=e.pos,
        mao=e.mao,
        acento=e.acento,
        desvio_ms=None if desvio is None else round(desvio, 1),
        no_tempo=desvio is not None and abs(desvio) <= ON_TIME_MS,
        forca=forca,
        forte=forte,
        peca=b.peca if b is not None else None,
        zona=b.zona if b is not None else None,
        enfeite=enfeite,
    )


def _r(x: float | None, nd: int = 1) -> float | None:
    return None if x is None else round(x, nd)


def _media(xs: list[float]) -> float | None:
    return statistics.fmean(xs) if xs else None


def _dp(xs: list[float]) -> float | None:
    return statistics.pstdev(xs) if xs else None


def _pct(n: int, de: int) -> float:
    return round(n / de * 100, 1) if de else 0.0


def _mao(notas: list[NotaResultado], mao: Mao) -> MaoResultado:
    daqui = [n for n in notas if n.mao == mao]
    d = [n.desvio_ms for n in daqui if n.desvio_ms is not None]
    return MaoResultado(
        notas=len(daqui),
        batidas=len(d),
        media_ms=_r(_media(d)),
        firmeza_ms=_r(_dp(d)),
        pct_no_tempo=_pct(sum(n.no_tempo for n in daqui), len(daqui)),
    )


def _quartos(notas: list[NotaResultado]) -> list[float | None]:
    grupos: list[list[float]] = [[], [], [], []]
    total = len(notas)
    for i, n in enumerate(notas):
        if n.desvio_ms is not None:
            grupos[min(3, i * 4 // total)].append(n.desvio_ms)
    return [_r(_media(g)) for g in grupos]


def arredondar_pct(pct: float) -> int:
    """Como no protótipo (`Math.round`): meio para cima."""
    return math.floor(pct + 0.5)


def _tentativa(notas: list[NotaResultado], extras: int, forca_medida: bool) -> TentativaResultado:
    d = [n.desvio_ms for n in notas if n.desvio_ms is not None]
    no_tempo = sum(n.no_tempo for n in notas)
    pct = _pct(no_tempo, len(notas))
    quartos = _quartos(notas)
    q0, q3 = quartos[0], quartos[3]
    direita, esquerda = _mao(notas, "R"), _mao(notas, "L")
    acentos = [n for n in notas if n.acento]
    outras = [n for n in notas if not n.acento]
    fortes: int | None = None
    fora: int | None = None
    contraste: float | None = None
    if forca_medida:
        fortes = sum(bool(n.forte) for n in acentos)
        fora = sum(bool(n.forte) for n in outras)
        fa = _media([n.forca for n in acentos if n.forca is not None])
        fo = _media([n.forca for n in outras if n.forca is not None])
        contraste = _r(fa / fo, 2) if fa is not None and fo else None
    enfeites = [n.enfeite for n in notas if n.enfeite is not None]
    achados = [en for en in enfeites if en.distancia_ms is not None]
    tempo_ok = arredondar_pct(pct) >= CLEAN_PCT
    forca_ok = not forca_medida or (fortes == len(acentos) and fora == 0)
    return TentativaResultado(
        notas=len(notas),
        batidas=len(d),
        faltas=len(notas) - len(d),
        extras=extras,
        no_tempo=no_tempo,
        pct_no_tempo=pct,
        media_ms=_r(_media(d)),
        mediana_ms=_r(statistics.median(d) if d else None),
        firmeza_ms=_r(_dp(d)),
        quartos_ms=quartos,
        aceleracao_ms=_r(q3 - q0) if q0 is not None and q3 is not None else None,
        direita=direita,
        esquerda=esquerda,
        esquerda_menos_direita_ms=(
            _r(esquerda.media_ms - direita.media_ms)
            if esquerda.media_ms is not None and direita.media_ms is not None
            else None
        ),
        acentos=len(acentos),
        acentos_fortes=fortes,
        fortes_fora=fora,
        contraste=contraste,
        enfeites_pedidos=sum(en.pedidos for en in enfeites),
        enfeites_achados=sum(en.achados for en in enfeites),
        enfeites_chapados=sum(en.chapado for en in enfeites),
        enfeite_medio_ms=_r(
            _media([en.distancia_ms for en in achados if en.distancia_ms is not None])
        ),
        limpa=tempo_ok and forca_ok,
    )


def _posicoes(rudimento: Rudimento, notas: list[NotaResultado]) -> list[PosicaoResultado]:
    out: list[PosicaoResultado] = []
    for indice, nota in enumerate(rudimento.notas):
        daqui = [n for n in notas if n.indice == indice]
        d = [n.desvio_ms for n in daqui if n.desvio_ms is not None]
        f = [n.forca for n in daqui if n.forca is not None]
        fortes = [n.forte for n in daqui if n.desvio_ms is not None and n.forte is not None]
        out.append(
            PosicaoResultado(
                indice=indice,
                pos=nota.pos,
                mao=nota.mao,
                acento=nota.acento,
                notas=len(daqui),
                batidas=len(d),
                faltas=len(daqui) - len(d),
                desvio_medio_ms=_r(_media(d)),
                escaparam=sum(abs(x) > ON_TIME_MS for x in d),
                forca_media=_r(_media(f), 3),
                forca_dp=_r(_dp(f), 3),
                fortes=sum(fortes) if fortes else None,
            )
        )
    return out


def _compassos(notas: list[NotaResultado], forca_medida: bool) -> list[CompassoResultado]:
    out: list[CompassoResultado] = []
    if not notas:
        return out
    for c in range(1, notas[-1].compasso + 1):
        daqui = [n for n in notas if n.compasso == c]
        no_tempo = sum(n.no_tempo for n in daqui)
        forca_ok = None if not forca_medida else all(bool(n.forte) == n.acento for n in daqui)
        out.append(
            CompassoResultado(
                compasso=c,
                notas=len(daqui),
                no_tempo=no_tempo,
                pct_no_tempo=_pct(no_tempo, len(daqui)),
                tempo_ok=no_tempo == len(daqui),
                forca_ok=forca_ok,
            )
        )
    return out


def _fatos(
    rudimento: Rudimento,
    notas: list[NotaResultado],
    t: TentativaResultado,
    posicoes: list[PosicaoResultado],
    compassos: list[CompassoResultado],
    forca_medida: bool,
    bluetooth: bool = False,
) -> Fatos:
    """Com o som por Bluetooth, o lado (adiantado ou atrasado no geral) não é medido."""
    escapa = _nota_que_escapa(posicoes)
    fatos_escapa = escapa if escapa and abs(escapa.desvio_medio_ms) > WORST_NOTE_MS else None
    fracos = t.acentos - (t.acentos_fortes or 0)
    return Fatos(
        tempo=FatoTempo(
            codigo=_codigo_tempo(t, bluetooth),
            media_ms=t.media_ms,
            firmeza_ms=t.firmeza_ms,
            aceleracao_ms=t.aceleracao_ms,
            lado="on_click" if bluetooth else _lado(t.media_ms),
            firmeza=_firmeza(t.firmeza_ms),
            fim=_fim(t.aceleracao_ms),
        ),
        maos=FatoMaos(
            escapa=fatos_escapa,
            esquerda_menos_direita_ms=t.esquerda_menos_direita_ms,
            lados=_lados(t.esquerda_menos_direita_ms),
            niveis=[nivel_nota(p.desvio_medio_ms) for p in posicoes],
        ),
        dinamica=FatoDinamica(
            codigo=_codigo_dinamica(rudimento, t, forca_medida),
            acentos=t.acentos,
            fracos=fracos if forca_medida else 0,
            fortes_fora=t.fortes_fora or 0,
            fracas=_fracas(notas) if forca_medida else None,
        ),
        notas=FatoNotas(
            compassos_com_erro=[
                c.compasso for c in compassos if not c.tempo_ok or c.forca_ok is False
            ]
        ),
        motivo=[] if t.limpa else _motivo(t, escapa, forca_medida, bluetooth),
    )


def _nota_que_escapa(posicoes: list[PosicaoResultado]) -> NotaQueEscapa | None:
    """A nota da sequência com o maior desvio médio, entre as que bateram pelo menos 2 vezes."""
    candidatas = [p for p in posicoes if p.batidas >= 2 and p.desvio_medio_ms is not None]
    if not candidatas:
        return None
    p = max(candidatas, key=lambda x: abs(x.desvio_medio_ms or 0.0))
    assert p.desvio_medio_ms is not None
    return NotaQueEscapa(indice=p.indice, mao=p.mao, desvio_medio_ms=p.desvio_medio_ms)


def _codigo_tempo(t: TentativaResultado, bluetooth: bool = False) -> CodigoTempo:
    """O selo da aba Tempo, na ordem do protótipo: o fim mudou, a média saiu do clique, solto.

    Com o som por Bluetooth, a média não diz nada (as batidas foram centradas): fica de fora."""
    if t.aceleracao_ms is not None and abs(t.aceleracao_ms) >= DRIFT_MS:
        return "rushed_end" if t.aceleracao_ms < 0 else "dragged_end"
    if not bluetooth and t.media_ms is not None and abs(t.media_ms) > CENTER_MS:
        return "ahead" if t.media_ms < 0 else "behind"
    if t.firmeza_ms is None or t.firmeza_ms > FIRM_SD_MS:
        return "loose"
    return "on_click"


def _lado(media: float | None) -> CodigoLado:
    if media is None or abs(media) <= CENTER_MS:
        return "on_click"
    return "ahead" if media < 0 else "behind"


def _firmeza(dp: float | None) -> CodigoFirmeza:
    if dp is not None and dp <= FIRM_SD_MS:
        return "firm"
    if dp is not None and dp <= LOOSE_SD_MS:
        return "loose"
    return "spread"


def _fim(aceleracao: float | None) -> CodigoFim:
    if aceleracao is None or abs(aceleracao) < DRIFT_MS:
        return "same"
    return "rushed" if aceleracao < 0 else "dragged"


def _lados(e_menos_d: float | None) -> CodigoLados | None:
    if e_menos_d is None:
        return None
    if abs(e_menos_d) < HANDS_SAME_MS:
        return "same"
    return "left_late" if e_menos_d > 0 else "left_early"


def nivel_nota(desvio: float | None) -> NivelNota:
    """Mãos: a nota está ok, solta (mais de 8 ms de média) ou escapa (mais de 15 ms)."""
    a = abs(desvio) if desvio is not None else 0.0
    if a > ESCAPES_MS:
        return "escapes"
    if a > WORST_NOTE_MS:
        return "loose"
    return "ok"


def _fracas(notas: list[NotaResultado]) -> CodigoFracas | None:
    f = [n.forca for n in notas if not n.acento and n.forca is not None]
    if not f:
        return None
    dp = statistics.pstdev(f)
    if dp <= SOFT_EVEN:
        return "even"
    return "some" if dp <= SOFT_SOME else "uneven"


def _codigo_dinamica(
    rudimento: Rudimento, t: TentativaResultado, forca_medida: bool
) -> CodigoDinamica:
    if not forca_medida:
        return "not_measured"
    if not any(n.acento for n in rudimento.notas):
        return "no_accents" if not t.fortes_fora else "extra_strong"
    if t.acentos_fortes is not None and t.acentos_fortes < t.acentos:
        return "weak"
    if t.fortes_fora:
        return "extra_strong"
    return "all"


def _motivo(
    t: TentativaResultado,
    escapa: NotaQueEscapa | None,
    forca_medida: bool,
    bluetooth: bool = False,
) -> list[Motivo]:
    """Os fatos que derrubaram o critério, na ordem do protótipo."""
    out: list[Motivo] = []
    pct = arredondar_pct(t.pct_no_tempo)
    if pct < CLEAN_PCT:
        fora = t.notas - t.no_tempo
        out.append(_porque(t, escapa, fora, CLEAN_PCT - pct, bluetooth))
    if forca_medida:
        fracos = t.acentos - (t.acentos_fortes or 0)
        if t.acentos and fracos:
            out.append(Motivo(codigo="weak_accents", quantos=fracos, de=t.acentos))
        elif t.fortes_fora:
            out.append(Motivo(codigo="strong_misplaced", quantos=t.fortes_fora))
    return out


def _porque(
    t: TentativaResultado,
    escapa: NotaQueEscapa | None,
    fora: int,
    faltou: int,
    bluetooth: bool = False,
) -> Motivo:
    def m(porque: Porque, **kw: object) -> Motivo:
        return Motivo(codigo="time", faltou_pct=faltou, porque=porque, **kw)  # type: ignore[arg-type]

    # Faltas que pesam mais que as batidas fora do tempo são o motivo (o protótipo não tem faltas).
    if t.faltas and t.faltas * 2 >= fora:
        return m("missed", quantos=t.faltas)
    if t.aceleracao_ms is not None and abs(t.aceleracao_ms) >= DRIFT_MS:
        return m("rushed" if t.aceleracao_ms < 0 else "dragged", ms=abs(t.aceleracao_ms))
    if not bluetooth and t.media_ms is not None and abs(t.media_ms) >= REASON_TENDENCY_MS:
        return m("ahead" if t.media_ms < 0 else "behind", ms=abs(t.media_ms))
    if escapa and abs(escapa.desvio_medio_ms) >= REASON_NOTE_MS:
        return m("note", indice=escapa.indice, mao=escapa.mao, ms=escapa.desvio_medio_ms)
    return m("spread", ms=t.firmeza_ms)
