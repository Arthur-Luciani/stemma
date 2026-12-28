"""Confere o fator do acento da Prática (`STRONG_RATIO`, ADR 0039, #359) no Groove MIDI Dataset.

O Groove (Magenta, CC BY 4.0) são 13,6 h de bateristas numa bateria eletrônica Roland TD-11, com a
força de cada nota. Ele não diz quais notas são acentos. Aqui, cada trecho de 4 compassos ganha o
gabarito dos OUTROS compassos da mesma apresentação: a posição do compasso (em semicolcheias) em que
a caixa costuma sair forte é acento, e aquela em que costuma sair fraca é nota comum. A regra do app
então julga cada nota do trecho, e se conta quantos acentos ela perde e quantas notas comuns toma
por fortes.

    python scripts/acento_bench.py groove-v1.0.0-midionly.zip

O zip (3 MB) sai de https://magenta.tensorflow.org/datasets/groove e não vai para o repositório.
Só usa a biblioteca padrão.
"""

import csv
import hashlib
import io
import random
import statistics
import struct
import sys
import zipfile
from collections import Counter, defaultdict

SHA256 = "651cbc524ffb891be1a3e46d89dc82a1cecb09a57c748c7b45b844c4841dcc1e"
SNARE = {38, 40}  # pele e aro da caixa da TD-11
SLOTS = 16  # semicolcheias num compasso de 4/4
WINDOW = 4  # compassos, a duração padrão da tentativa
MIN_HITS = 4  # de cada lado, no trecho
FACTORS = [round(1.3 + 0.1 * i, 1) for i in range(13)]
# Quanto a posição forte mais fraca precisa passar da comum mais forte para haver gabarito.
GAPS = (1.3, 1.5, 2.0)


def note_ons(data: bytes) -> list[tuple[float, int, int]]:
    """(tempo em semínimas, nota, força) de cada nota tocada num arquivo MIDI."""
    tracks, division = struct.unpack(">HH", data[10:14])
    pos, out = 14, []

    def varlen(q: int) -> tuple[int, int]:
        value = 0
        while True:
            byte = data[q]
            q += 1
            value = value << 7 | byte & 0x7F
            if byte < 0x80:
                return value, q

    for _ in range(tracks):
        q = pos + 8
        pos = end = q + struct.unpack(">I", data[pos + 4 : pos + 8])[0]
        tick = status = 0
        while q < end:
            delta, q = varlen(q)
            tick += delta
            if data[q] == 0xFF:
                size, q = varlen(q + 2)
                q += size
                continue
            if data[q] in (0xF0, 0xF7):
                size, q = varlen(q + 1)
                q += size
                continue
            if data[q] & 0x80:
                status = data[q]
                q += 1
            size = 1 if status >> 4 in (0xC, 0xD) else 2
            if status >> 4 == 9 and data[q + 1] > 0:
                out.append((tick / division, data[q], data[q + 1]))
            q += size
    return sorted(out)


def windows(bars: dict[int, dict[int, int]]):
    """De cada trecho: as notas (posição, força) e a força mediana da posição nos outros compassos."""
    total = max(bars, default=-1) + 1
    for start in range(0, total - WINDOW + 1, WINDOW):
        inside = range(start, start + WINDOW)
        others = [b for b in range(total) if b not in inside]
        if len(others) < WINDOW:
            continue
        usual = {}
        for slot in range(SLOTS):
            forces = [bars[b][slot] for b in others if slot in bars.get(b, {})]
            if len(forces) >= max(3, len(others) / 2):
                usual[slot] = statistics.median(forces)
        hits = [(s, f) for b in inside for s, f in bars.get(b, {}).items() if s in usual]
        if len(hits) >= 2 * MIN_HITS and len(usual) >= 2:
            yield hits, usual


def split(hits, usual, gap: float):
    """(comuns, acentos) do trecho, cortando as posições no maior salto; `None` sem contraste."""
    order = sorted(usual, key=usual.get)
    jump, at = max((usual[b] / usual[a], i) for i, (a, b) in enumerate(zip(order, order[1:])))
    if jump < gap:
        return None
    soft = set(order[: at + 1])
    plain = [f for s, f in hits if s in soft]
    accents = [f for s, f in hits if s not in soft]
    return (plain, accents) if min(len(plain), len(accents)) >= MIN_HITS else None


def rates(parts, factor: float | None) -> tuple[float, float]:
    """A parte dos acentos perdidos e a das notas comuns tomadas por fortes. Sem fator, o corte fixo
    que a Prática usava antes (84 de 127)."""
    lost = stray = 0
    for plain, accents in parts:
        cut = 84 if factor is None else factor * statistics.median(plain)
        lost += sum(f < cut for f in accents)
        stray += sum(f >= cut for f in plain)
    return lost / sum(len(a) for _, a in parts), stray / sum(len(p) for p, _ in parts)


def main(path: str) -> None:
    raw = open(path, "rb").read()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        sys.exit("O arquivo não é o groove-v1.0.0-midionly.zip (o SHA256 não confere).")
    played = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as groove:
        rows = csv.DictReader(io.StringIO(groove.read("groove/info.csv").decode()))
        for row in rows:
            if row["beat_type"] != "beat" or row["time_signature"] != "4-4":
                continue
            bars: dict[int, dict[int, int]] = defaultdict(dict)
            for t, note, force in note_ons(groove.read("groove/" + row["midi_filename"])):
                slot = round(t * 4)
                # Fora da grade de semicolcheias (viradas, tercinas) não há posição para comparar.
                if note in SNARE and abs(t * 4 - slot) <= 0.35:
                    bar, s = divmod(slot, SLOTS)
                    bars[bar][s] = max(force, bars[bar].get(s, 0))
            played[row["id"]] = (row["drummer"], list(windows(bars)))

    for gap in GAPS:
        parts = {}
        for name, (_, found) in played.items():
            own = [p for hits, usual in found if (p := split(hits, usual, gap))]
            if own:
                parts[name] = own
        flat = [p for own in parts.values() for p in own]
        print(
            f"\nSalto de {gap}: {len(flat)} trechos de {len(parts)} apresentações,"
            f" {len({played[n][0] for n in parts})} bateristas,"
            f" {sum(len(a) for _, a in flat)} acentos e {sum(len(p) for p, _ in flat)} comuns"
        )
        print("fator  perdidos  falsos  erro médio")
        table = {n: {k: rates(own, k) for k in FACTORS} for n, own in parts.items()}
        for k in FACTORS:
            lost = statistics.fmean(t[k][0] for t in table.values())
            stray = statistics.fmean(t[k][1] for t in table.values())
            print(f"{k:>5}  {lost:>8.1%}  {stray:>6.1%}  {(lost + stray) / 2:>10.1%}")
        fixed = [rates(own, None) for own in parts.values()]
        lost, stray = (statistics.fmean(x) for x in zip(*fixed))
        print(f" fixo  {lost:>8.1%}  {stray:>6.1%}  {(lost + stray) / 2:>10.1%}")
        rng, best = random.Random(1), Counter()
        for _ in range(1000):
            sample = rng.choices(list(table.values()), k=len(table))
            best[min(FACTORS, key=lambda k: sum(sum(t[k]) for t in sample))] += 1
        print("melhor fator em 1000 sorteios das apresentações:", dict(sorted(best.items())))

    even = [
        [f for _, f in hits]
        for _, found in played.values()
        for hits, usual in found
        if max(usual.values()) / min(usual.values()) < 1.25
        and statistics.median(f for _, f in hits) <= 100
    ]
    print(f"\nSem contraste, longe do teto (mediana até 100 de 127): {len(even)} trechos")
    for k in FACTORS:
        over = [sum(f >= k * statistics.median(x) for f in x) / len(x) for x in even]
        some, many = sum(o > 0 for o in over), sum(o > 0.1 for o in over)
        print(f"{k:>5}  com alguma forte {some}, mais de 10% {many}")


if __name__ == "__main__":
    main(sys.argv[1])
