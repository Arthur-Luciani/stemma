"""Alinhamento das batidas com a grade esperada (ADR 0039, "Análise no PC").

Cada nota esperada fica com no máximo uma batida, na ordem, dentro de meio espaço da grade para
cada lado. Numa nota com enfeite, as batidas logo antes da principal (até 60 ms) são o enfeite.
A atribuição é resolvida por programação dinâmica: primeiro o máximo de notas com batida, depois o
máximo de enfeites achados (assim a principal de um flam nunca fica com a batida do enfeite), por
fim o menor desvio somado.
"""

from dataclasses import dataclass

from app.domain.practice.constants import GRACE_MAX_MS
from app.domain.practice.grid import Esperada


@dataclass(frozen=True, slots=True)
class Batida:
    """Uma batida bruta, em ms desde o primeiro tempo. Campo que a porta não mede fica `None`."""

    t: float
    forca: float | None = None
    peca: str | None = None
    zona: str | None = None


@dataclass(frozen=True, slots=True)
class Casamento:
    """O que a nota esperada `k` recebeu: a batida principal e as do enfeite (índices)."""

    k: int
    principal: int | None
    enfeites: tuple[int, ...] = ()


# Pontuação comparada como tupla: (notas com batida, enfeites achados, -desvio somado).
_Pontos = tuple[int, int, float]


@dataclass(frozen=True, slots=True)
class _Passo:
    """O caminho da programação dinâmica, como lista ligada (do último casamento ao primeiro)."""

    anterior: "_Passo | None"
    k: int
    principal: int
    enfeites: tuple[int, ...]


_Caminho = _Passo | None


def _soma(a: _Pontos, notas: int, enfeites: int, desvio: float) -> _Pontos:
    return (a[0] + notas, a[1] + enfeites, a[2] - desvio)


def alinhar(esperadas: list[Esperada], batidas: list[Batida], meio: float) -> list[Casamento]:
    """Casa as notas `esperadas` (em ordem) com as `batidas` (em ordem de tempo).

    `meio` é meio espaço da grade, em ms. O estado da programação dinâmica é a última batida já
    usada; só sobrevivem os estados que nenhum outro supera (usou menos batidas e pontuou mais).
    """
    ts = [b.t for b in batidas]
    # estado: última batida usada (-1 = nenhuma) → (pontos, caminho)
    estados: dict[int, tuple[_Pontos, _Caminho]] = {-1: ((0, 0, 0.0), None)}
    inicio = 0
    alcance = 0
    for e in esperadas:
        while inicio < len(ts) and ts[inicio] < e.t - meio:
            inicio += 1
        # As batidas antes de `alcance` não servem mais (nem como enfeite): os estados que só
        # diferem nelas são iguais daqui em diante, e fica o melhor deles.
        while alcance < len(ts) and ts[alcance] < e.t - meio - GRACE_MAX_MS:
            alcance += 1
        estados = _junta_antes(estados, alcance - 1)
        candidatas: list[int] = []
        j = inicio
        while j < len(ts) and ts[j] <= e.t + meio:
            candidatas.append(j)
            j += 1

        novos: dict[int, tuple[_Pontos, _Caminho]] = dict(estados)  # falta: o estado não muda
        for ultima, (pontos, caminho) in estados.items():
            for j in candidatas:
                if j <= ultima:
                    continue
                desvio = abs(ts[j] - e.t)
                for g in range(e.enfeite + 1):
                    enf = tuple(range(j - g, j))
                    if g and (j - g <= ultima or ts[j] - ts[j - g] > GRACE_MAX_MS):
                        break
                    p = _soma(pontos, 1, g, desvio)
                    atual = novos.get(j)
                    if atual is None or p > atual[0]:
                        novos[j] = (p, _Passo(caminho, e.k, j, enf))
        estados = _fronteira(novos)

    _, melhor = max(estados.values(), key=lambda v: v[0])
    casados: dict[int, Casamento] = {}
    no = melhor
    while no is not None:
        casados[no.k] = Casamento(k=no.k, principal=no.principal, enfeites=no.enfeites)
        no = no.anterior
    return [casados.get(e.k, Casamento(k=e.k, principal=None)) for e in esperadas]


def _junta_antes(
    estados: dict[int, tuple[_Pontos, _Caminho]], limite: int
) -> dict[int, tuple[_Pontos, _Caminho]]:
    """Os estados que pararam antes de `limite` viram um só, o melhor, em `limite`."""
    antigos = [v for ultima, v in estados.items() if ultima < limite]
    if not antigos:
        return estados
    out = {ultima: v for ultima, v in estados.items() if ultima >= limite}
    melhor = max(antigos, key=lambda v: v[0])
    atual = out.get(limite)
    if atual is None or melhor[0] > atual[0]:
        out[limite] = melhor
    return out


def _fronteira(
    estados: dict[int, tuple[_Pontos, _Caminho]],
) -> dict[int, tuple[_Pontos, _Caminho]]:
    """Tira os estados superados: outro usou até a mesma batida e pontuou pelo menos igual."""
    out: dict[int, tuple[_Pontos, _Caminho]] = {}
    melhor: _Pontos | None = None
    for ultima in sorted(estados):
        pontos = estados[ultima][0]
        if melhor is not None and pontos <= melhor:
            continue
        out[ultima] = estados[ultima]
        melhor = pontos
    return out
