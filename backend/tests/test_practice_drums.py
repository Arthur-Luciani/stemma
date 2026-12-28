"""O perfil da bateria (ADR 0040, issues #326 e #331): peças, sons, escolha pelo nome
do aparelho e preparo do kit."""

import contextlib

import pytest

from app.domain.practice.drums.profile import DrumPiece, DrumSetupError, Piece, SoundKind
from app.domain.practice.drums.registry import PROFILES, profile_by_id, profile_for_device
from app.domain.practice.drums.td07 import Td07Profile
from tests.td07_fake import (
    FACTORY,
    FACTORY_ORIGINALS,
    FACTORY_TIMBRES,
    READY,
    FakeTd07,
    prepare,
)

TD07 = Td07Profile()

# O mapa que o celular usava (`ports/td07.ts`), nota a nota.
NOTES = {
    36: ("kick", None),
    38: ("snare", "head"),
    40: ("snare", "rim"),
    37: ("snare", "rim"),
    48: ("tom1", "head"),
    50: ("tom1", "rim"),
    45: ("tom2", "head"),
    47: ("tom2", "rim"),
    43: ("tom3", "head"),
    58: ("tom3", "rim"),
    42: ("hihat", None),
    22: ("hihat", None),
    46: ("hihat", None),
    26: ("hihat", None),
    49: ("crash", None),
    55: ("crash", None),
    57: ("crash2", None),
    52: ("crash2", None),
    51: ("ride", None),
    59: ("ride", None),
    53: ("ride", None),
}
HIHAT_PEDAL = 44


def note_on(note: int, velocity: int = 100, channel: int = 10) -> bytes:
    return bytes((0x90 | (channel - 1), note, velocity))


# ------------------------------------------------------------------ registro


@pytest.mark.parametrize("name", ["TD-07", "TD-07KV", "TD-07 MIDI", "Roland TD-07", "td07"])
def test_td07_pelo_nome_do_aparelho(name: str) -> None:
    profile = profile_for_device(name)
    assert profile is not None
    assert profile.id == "td07"


@pytest.mark.parametrize("name", ["", "Bateria", "TD-17", "TD-070", "STD-07", "DTX6K-X"])
def test_outro_aparelho_fica_sem_perfil(name: str) -> None:
    assert profile_for_device(name) is None


def test_perfil_pelo_id() -> None:
    assert [p.id for p in PROFILES] == ["td07"]
    assert profile_by_id("td07") is PROFILES[0]
    assert profile_by_id("dtx") is None


# ------------------------------------------------------------------ peça de cada batida


def test_mapa_de_notas_inteiro() -> None:
    """As 128 notas: as do mapa, o pedal do chimbal de fora e o resto como batida sem peça."""
    for note in range(128):
        hit = TD07.piece(note_on(note, 127))
        if note == HIHAT_PEDAL:
            assert hit is None
        else:
            assert hit is not None
            assert (hit.piece, hit.zone) == NOTES.get(note, (None, None)), note


def test_batida_na_caixa_com_a_forca() -> None:
    # Os bytes do exemplo da especificação: nota 38, força 105.
    assert TD07.piece(bytes.fromhex("99 26 69")) == Piece(
        force=105 / 127, piece=DrumPiece.SNARE, zone="head"
    )


def test_batida_vale_em_qualquer_canal() -> None:
    assert TD07.piece(note_on(38, channel=1)) == TD07.piece(note_on(38, channel=10))


@pytest.mark.parametrize(
    "midi",
    [
        "99 26 00",  # note on com força 0: soltou a nota
        "89 26 40",  # note off
        "b9 04 5a",  # abertura do chimbal (CC 4)
        "c9 31",  # a pessoa trocou de kit no módulo
        "f0 41 10 00 00 00 75 12 00 00 00 00 31 4f f7",  # SysEx
        "f8",  # relógio
        "99 26",  # mensagem cortada
        "",
    ],
)
def test_o_que_nao_e_batida(midi: str) -> None:
    assert TD07.piece(bytes.fromhex(midi)) is None


# ------------------------------------------------------------------ sons


def test_clique_tempo_1_e_rudimento_saem_em_notas_diferentes_do_canal_10() -> None:
    assert TD07.sound(SoundKind.CLICK) == bytes.fromhex("99 39 3c")
    assert TD07.sound(SoundKind.CLICK, strong=True) == bytes.fromhex("99 35 7f")
    assert TD07.sound(SoundKind.RUDIMENT, strong=True) == bytes.fromhex("99 34 7f")
    for kind in SoundKind:
        for strong in (True, False):
            status, note, velocity = TD07.sound(kind, strong)
            assert status == 0x99
            if kind is SoundKind.CLICK:
                assert note == (53 if strong else 57)
            else:
                assert note == 52
            assert 1 <= velocity <= 127


@pytest.mark.parametrize(
    ("kind", "strong", "velocity"),
    [
        (SoundKind.CLICK, True, 127),
        (SoundKind.CLICK, False, 60),
        (SoundKind.RUDIMENT, True, 127),
        (SoundKind.RUDIMENT, False, 60),
        (SoundKind.GRACE, False, 40),
    ],
)
def test_forcas_aprovadas_de_ouvido(kind: SoundKind, strong: bool, velocity: int) -> None:
    assert TD07.sound(kind, strong)[2] == velocity


def test_enfeite_nao_tem_acento() -> None:
    assert TD07.sound(SoundKind.GRACE, strong=True) == TD07.sound(SoundKind.GRACE)


# ------------------------------------------------------------------ preparo


def writes(drum: FakeTd07) -> list[str]:
    """O que o app escreveu na bateria: endereço e valor, sem o resto da mensagem."""
    return [m[8:-2].hex(" ").upper() for m in drum.received if m[0] == 0xF0 and m[7] == 0x12]


def test_conversa_com_a_bateria_como_na_prova() -> None:
    """Ordem e endereços da #322, da #324 e da #346: em cada peça, lê o que há, acerta o timbre e só
    então o ajuste; a troca do kit é a última."""
    drum = FakeTd07(kit=12)
    steps = prepare(drum)

    assert [m for s in steps for m in s.send] == [
        bytes.fromhex(m)
        for m in (
            "F0 41 10 00 00 00 75 11 00 00 00 00 00 00 00 01 7F F7",  # que kit está em uso
            "F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7",  # clique: timbre
            "F0 41 10 00 00 00 75 11 03 62 6A 01 00 00 00 02 2E F7",  # Pitch
            "F0 41 10 00 00 00 75 11 03 62 6A 03 00 00 00 02 2C F7",  # Decay
            "F0 41 10 00 00 00 75 12 03 62 4A 00 00 00 08 09 40 F7",  # 94 → 137
            "F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7",
            "F0 41 10 00 00 00 75 11 03 62 6A 01 00 00 00 02 2E F7",  # Pitch novo
            "F0 41 10 00 00 00 75 12 03 62 6A 01 0B 0B 1A F7",  # → -69
            "F0 41 10 00 00 00 75 11 03 62 6A 01 00 00 00 02 2E F7",
            "F0 41 10 00 00 00 75 11 03 62 4B 00 00 00 00 04 4C F7",  # rudimento: timbre
            "F0 41 10 00 00 00 75 11 03 62 6B 01 00 00 00 02 2D F7",  # Pitch
            "F0 41 10 00 00 00 75 11 03 62 6B 03 00 00 00 02 2B F7",  # Decay
            "F0 41 10 00 00 00 75 12 03 62 4B 00 00 00 08 06 42 F7",  # 95 → 134
            "F0 41 10 00 00 00 75 11 03 62 4B 00 00 00 00 04 4C F7",
            "F0 41 10 00 00 00 75 11 03 62 6B 03 00 00 00 02 2B F7",  # Decay novo
            "F0 41 10 00 00 00 75 12 03 62 6B 03 03 02 28 F7",  # → 50
            "F0 41 10 00 00 00 75 11 03 62 6B 03 00 00 00 02 2B F7",
            "F0 41 10 00 00 00 75 11 03 62 4E 00 00 00 00 04 49 F7",  # tempo 1: timbre
            "F0 41 10 00 00 00 75 11 03 62 6E 01 00 00 00 02 2A F7",  # Pitch
            "F0 41 10 00 00 00 75 11 03 62 6E 03 00 00 00 02 28 F7",  # Decay
            "F0 41 10 00 00 00 75 12 03 62 4E 00 00 00 08 09 3C F7",  # 84 → 137
            "F0 41 10 00 00 00 75 11 03 62 4E 00 00 00 00 04 49 F7",
            "F0 41 10 00 00 00 75 11 03 62 6E 01 00 00 00 02 2A F7",  # Pitch novo
            "F0 41 10 00 00 00 75 12 03 62 6E 01 0E 07 17 F7",  # → -25
            "F0 41 10 00 00 00 75 11 03 62 6E 01 00 00 00 02 2A F7",
            "C9 31",  # kit 50
            "F0 41 10 00 00 00 75 11 00 00 00 00 00 00 00 01 7F F7",
        )
    ]
    assert (drum.kit, drum.sounds) == (50, READY)
    assert steps[-1].done
    assert steps[-1].restore == (bytes.fromhex("C9 0B"),)


def test_o_ajuste_vem_depois_do_timbre_que_o_apaga() -> None:
    drum = FakeTd07()
    prepare(drum)
    assert writes(drum) == [
        "03 62 4A 00 00 00 08 09",
        "03 62 6A 01 0B 0B",  # Pitch -69, como na #362
        "03 62 4B 00 00 00 08 06",
        "03 62 6B 03 03 02",  # Decay 50
        "03 62 4E 00 00 00 08 09",
        "03 62 6E 01 0E 07",  # Pitch -25
    ]


def test_uma_mensagem_por_passo_e_a_espera_de_cada_uma() -> None:
    for step in prepare(FakeTd07())[:-1]:
        (message,) = step.send
        if message[0] == 0xF0 and message[7] == 0x11:
            assert (step.await_replies, step.wait_ms) == (1, 0)
        else:
            # Timbre, Pitch e Decay: 1,2 s. Kit: 0,8 s, bem acima dos 200 ms em que
            # o som se acerta (#324).
            assert (step.await_replies, step.wait_ms) == (0, 800 if message[0] == 0xC9 else 1200)


def test_volta_ao_kit_de_antes() -> None:
    drum = FakeTd07(kit=30)
    last = prepare(drum)[-1]
    for message in last.restore:
        drum.receive(message)
    # Os sons ficam: o kit 50 é o da Prática, e o próximo preparo só confere.
    assert (drum.kit, drum.sounds) == (30, READY)
    assert [m[0] for s in prepare(drum, last.originals) for m in s.send] == [0xF0] * 7 + [
        0xC9,
        0xF0,
    ]


def test_o_que_desfaz_vai_antes_de_mudar_a_bateria() -> None:
    for step in prepare(FakeTd07(kit=12)):
        for message in step.send:
            if message[0] == 0xC9:
                assert step.originals["kit"] == 12 - 1
                assert step.restore == (bytes.fromhex("C9 0B"),)
            elif message[7] == 0x12:
                address = message[8:12].hex()
                assert step.originals[address] == FACTORY_ORIGINALS[address]
                if address.endswith("00"):
                    # O timbre apaga os outros dois da peça, então eles já têm de estar guardados.
                    piece = [a for a in FACTORY_ORIGINALS if a[5] == address[5]]
                    assert len(piece) == 3
                    assert step.originals.keys() >= set(piece)


def test_leitura_sem_resposta_ou_estragada_se_repete() -> None:
    lost = FakeTd07(lose_replies={1, 3, 7})
    assert prepare(lost)[-1].done
    assert (lost.kit, lost.sounds) == (50, READY)

    broken = FakeTd07(break_replies={0, 2, 6})
    assert prepare(broken)[-1].done
    assert (broken.kit, broken.sounds) == (50, READY)


def test_batida_e_resposta_atrasada_no_meio_nao_atrapalham() -> None:
    drum = FakeTd07(kit=12)
    late = drum.receive(bytes.fromhex("F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7"))
    noise = [note_on(38), bytes.fromhex("F0 7E 7F 06 02 F7"), *late]
    assert prepare(drum, noise=noise)[-1].done
    assert (drum.kit, drum.sounds) == (50, READY)


def test_sem_resposta_nenhuma_desiste_sem_mudar_nada() -> None:
    drum = FakeTd07(kit=12, lose_replies=set(range(100)))
    with pytest.raises(DrumSetupError) as exc:
        prepare(drum)
    assert exc.value.reason == "no_reply"
    assert len(drum.received) == 3
    assert (drum.kit, drum.sounds) == (12, FACTORY)


def test_timbre_que_nao_confere_e_escrito_de_novo_e_depois_desiste() -> None:
    once = FakeTd07(ignore_writes=1)
    assert prepare(once)[-1].done
    assert once.sounds == READY

    never = FakeTd07(kit=12, ignore_writes=100)
    with pytest.raises(DrumSetupError) as exc:
        prepare(never)
    assert exc.value.reason == "rejected"
    # Sem os sons certos, não muda de kit.
    assert never.kit == 12


def test_sem_program_change_muda_e_volta_por_sysex() -> None:
    drum = FakeTd07(kit=12, program_change=False)
    last = prepare(drum)[-1]
    assert drum.kit == 50
    assert drum.received[-2] == bytes.fromhex("F0 41 10 00 00 00 75 12 00 00 00 00 31 4F F7")
    for message in last.restore:
        drum.receive(message)
    assert drum.kit == 12


def test_kit_que_nao_muda_e_recusado() -> None:
    drum = FakeTd07(kit=12, program_change=False, sysex_kit=False)
    with pytest.raises(DrumSetupError) as exc:
        prepare(drum)
    assert exc.value.reason == "rejected"
    assert drum.kit == 12


def test_mudou_de_kit_sem_confirmar_volta_antes_de_desistir() -> None:
    # As 19 primeiras leituras são o kit e os sons; a confirmação do kit se perde.
    drum = FakeTd07(kit=12, lose_replies=set(range(19, 100)))
    with pytest.raises(DrumSetupError) as exc:
        prepare(drum)
    assert exc.value.reason == "no_reply"
    assert drum.received[-1] == bytes.fromhex("C9 0B")
    assert drum.kit == 12


def test_ja_no_kit_da_pratica_volta_ao_ultimo_conhecido() -> None:
    drum = FakeTd07(kit=12)
    originals = prepare(drum)[-1].originals
    # O Bluetooth caiu: a bateria ficou no 50, com os sons trocados.
    again = prepare(drum, originals)
    assert [m[0] for s in again for m in s.send] == [0xF0] * 7
    assert again[-1].restore == (bytes.fromhex("C9 0B"),)
    assert again[-1].originals == originals


def test_ja_no_kit_da_pratica_na_primeira_vez_nao_tem_volta() -> None:
    drum = FakeTd07(kit=50)
    last = prepare(drum)[-1]
    assert last.restore == ()
    assert "kit" not in last.originals
    assert (drum.kit, drum.sounds) == (50, READY)


def test_guarda_os_sons_de_antes_da_primeira_vez_e_o_kit_da_ultima() -> None:
    drum = FakeTd07(kit=12)
    first = prepare(drum)[-1].originals
    drum.kit = 30
    second = prepare(drum, first)[-1].originals
    assert first == {"kit": 11, **FACTORY_ORIGINALS}
    # O Pitch e o Decay são lidos antes de o timbre apagá-los, com sinal.
    assert (first["03626a01"], first["03626a03"]) == (-12, 80)
    assert second == {**first, "kit": 29}


@pytest.mark.parametrize("kit", [12, 50])
def test_som_trocado_no_app_chega_a_bateria_ja_preparada(kit: int) -> None:
    """O clique muda de timbre: só ele é escrito, com o Pitch que a troca apagou, e o de antes do
    app continua guardado."""
    drum = FakeTd07(kit=12)
    first = prepare(drum)[-1].originals
    drum.kit = kit
    drum.set_timbre("bow", 39)
    drum.received.clear()
    again = prepare(drum, first)
    assert writes(drum) == ["03 62 4A 00 00 00 08 09", "03 62 6A 01 0B 0B"]
    assert (drum.kit, drum.sounds) == (50, READY)
    assert again[-1].originals == first
    assert again[-1].restore == (bytes.fromhex("C9 0B"),)


def test_timbre_certo_com_o_ajuste_no_padrao_recebe_so_o_ajuste() -> None:
    """Como fica se o preparo cair entre o timbre e o Pitch, ou com os timbres postos à mão."""
    drum = FakeTd07()
    first = prepare(drum)[-1].originals
    drum.set_timbre("bow", 137)
    drum.set_timbre("edge", 134)
    drum.received.clear()
    assert prepare(drum, first)[-1].originals == first
    assert writes(drum) == ["03 62 6A 01 0B 0B", "03 62 6B 03 03 02"]
    assert drum.sounds == READY


def test_preparada_antes_do_ajuste_recebe_os_sons_e_nao_inventa_os_de_antes() -> None:
    """Como a do teste da #346: os timbres da #351, e só os de fábrica guardados. O Pitch e o Decay
    que ela mostra agora são os que o timbre do app carregou."""
    drum = FakeTd07(kit=50)
    drum.set_timbre("bow", 39)
    drum.set_timbre("edge", 134)
    drum.set_timbre("bell", 41)
    before = {"kit": 11, **FACTORY_TIMBRES}
    steps = prepare(drum, before)
    assert writes(drum) == [
        "03 62 4A 00 00 00 08 09",
        "03 62 6A 01 0B 0B",
        "03 62 6B 03 03 02",
        "03 62 4E 00 00 00 08 09",
        "03 62 6E 01 0E 07",
    ]
    assert (drum.kit, drum.sounds) == (50, READY)
    assert steps[-1].originals == before
    assert steps[-1].restore == (bytes.fromhex("C9 0B"),)


def test_preparada_e_devolvida_a_fabrica_recebe_tudo_de_novo() -> None:
    """A do Arthur hoje: o PC tem os timbres guardados, e ele os devolveu à mão."""
    drum = FakeTd07(kit=12)
    before = {"kit": 11, **FACTORY_TIMBRES}
    assert prepare(drum, before)[-1].originals == before
    assert (drum.kit, drum.sounds) == (50, READY)


def test_bateria_ja_preparada_com_dois_sons_recebe_o_terceiro() -> None:
    """O sino como veio de fábrica (#351): os três valores dele entram no que já estava guardado."""
    drum = FakeTd07(kit=12)
    del (first := dict(prepare(drum)[-1].originals))["03624e00"], first["03626e01"]
    del first["03626e03"]
    drum.kit, drum.sounds["bell"] = 12, dict(FACTORY["bell"])
    drum.received.clear()
    steps = prepare(drum, first)
    assert writes(drum) == ["03 62 4E 00 00 00 08 09", "03 62 6E 01 0E 07"]
    assert steps[-1].originals == {"kit": 11, **FACTORY_ORIGINALS}


def test_queda_no_meio_das_leituras_nao_perde_os_de_antes() -> None:
    """O timbre só entra no guardado junto com o Pitch e o Decay; senão o preparo seguinte acharia
    que a peça já era do app."""
    conversation = TD07.setup({})
    drum = FakeTd07(kit=12)
    step = next(conversation)
    seen = [step.originals]
    while step.send[0][7] != 0x12:
        step = conversation.send([r for m in step.send for r in drum.receive(m)])
        seen.append(step.originals)
    bow = {a: v for a, v in FACTORY_ORIGINALS.items() if a[5] == "a"}
    assert len(bow) == 3
    assert seen == [{}, *[{"kit": 11}] * 3, {"kit": 11, **bow}]


def test_ajuste_que_nao_confere_e_escrito_de_novo_e_depois_desiste() -> None:
    # A escrita 0 é o timbre do clique; a 1, o Pitch.
    once = FakeTd07(ignore_writes=1, ignore_from=1)
    assert prepare(once)[-1].done
    assert once.sounds == READY

    never = FakeTd07(kit=12, ignore_writes=2, ignore_from=1)
    with pytest.raises(DrumSetupError) as exc:
        prepare(never)
    assert exc.value.reason == "rejected"
    assert never.kit == 12


def test_ajuste_que_so_se_guarda_nao_impede_o_preparo() -> None:
    """O Decay do clique, o do tempo 1 e o Pitch do rudimento só são lidos, e o endereço deles não
    foi conferido na bateria."""
    silent = {"03626a03", "03626b01", "03626e03"}
    drum = FakeTd07(kit=12, silent=silent)
    last = prepare(drum)[-1]
    assert (drum.kit, drum.sounds) == (50, READY)
    assert last.originals == {
        "kit": 11,
        **{a: v for a, v in FACTORY_ORIGINALS.items() if a not in silent},
    }


@pytest.mark.parametrize("address", ["03626a01", "03626b03", "03626e01"])
def test_ajuste_da_pratica_que_nao_responde_desiste(address: str) -> None:
    drum = FakeTd07(kit=12, silent={address})
    with pytest.raises(DrumSetupError) as exc:
        prepare(drum)
    assert exc.value.reason == "no_reply"
    assert drum.kit == 12


def test_sysex_so_escreve_nos_enderecos_conferidos() -> None:
    """O fake recusa qualquer outro endereço; aqui, todos os caminhos juntos."""
    drums = [
        FakeTd07(),
        FakeTd07(program_change=False),
        FakeTd07(program_change=False, sysex_kit=False),
        FakeTd07(ignore_writes=100),
        FakeTd07(lose_replies=set(range(19, 100))),
    ]
    for drum in drums:
        with contextlib.suppress(DrumSetupError):
            prepare(drum)
        written = {m[8:12].hex() for m in drum.received if m[0] == 0xF0 and m[7] == 0x12}
        assert written <= {
            *("00000000", "03624a00", "03624b00", "03624e00"),
            *("03626a01", "03626b03", "03626e01"),
        }
