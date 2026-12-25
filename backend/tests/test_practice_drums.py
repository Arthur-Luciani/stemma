"""O perfil da bateria (ADR 0040, issues #326 e #331): peças, sons, escolha pelo nome
do aparelho e preparo do kit."""

import contextlib

import pytest

from app.domain.practice.drums.profile import DrumPiece, DrumSetupError, Piece, SoundKind
from app.domain.practice.drums.registry import PROFILES, profile_by_id, profile_for_device
from app.domain.practice.drums.td07 import Td07Profile
from tests.td07_fake import FakeTd07, prepare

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


def test_conversa_com_a_bateria_como_na_prova() -> None:
    """Ordem e endereços da #322 e da #324: lê o kit e os timbres, acerta e só então muda."""
    drum = FakeTd07(kit=12)
    steps = prepare(drum)

    assert [m for s in steps for m in s.send] == [
        bytes.fromhex(m)
        for m in (
            "F0 41 10 00 00 00 75 11 00 00 00 00 00 00 00 01 7F F7",  # que kit está em uso
            "F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7",  # timbre do clique
            "F0 41 10 00 00 00 75 12 03 62 4A 00 00 00 02 07 48 F7",  # 94 → 39
            "F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7",
            "F0 41 10 00 00 00 75 11 03 62 4B 00 00 00 00 04 4C F7",  # timbre do rudimento
            "F0 41 10 00 00 00 75 12 03 62 4B 00 00 00 08 06 42 F7",  # 95 → 134
            "F0 41 10 00 00 00 75 11 03 62 4B 00 00 00 00 04 4C F7",
            "F0 41 10 00 00 00 75 11 03 62 4E 00 00 00 00 04 49 F7",  # timbre do tempo 1
            "F0 41 10 00 00 00 75 12 03 62 4E 00 00 00 02 09 42 F7",  # 90 → 41
            "F0 41 10 00 00 00 75 11 03 62 4E 00 00 00 00 04 49 F7",
            "C9 31",  # kit 50
            "F0 41 10 00 00 00 75 11 00 00 00 00 00 00 00 01 7F F7",
        )
    ]
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (50, 39, 134, 41)
    assert steps[-1].done
    assert steps[-1].restore == (bytes.fromhex("C9 0B"),)


def test_uma_mensagem_por_passo_e_a_espera_de_cada_uma() -> None:
    for step in prepare(FakeTd07())[:-1]:
        (message,) = step.send
        if message[0] == 0xF0 and message[7] == 0x11:
            assert (step.await_replies, step.wait_ms) == (1, 0)
        else:
            # Timbre: 1,2 s. Kit: 0,8 s, bem acima dos 200 ms em que o som se acerta (#324).
            assert (step.await_replies, step.wait_ms) == (0, 800 if message[0] == 0xC9 else 1200)


def test_volta_ao_kit_de_antes() -> None:
    drum = FakeTd07(kit=30)
    for message in prepare(drum)[-1].restore:
        drum.receive(message)
    # Os sons ficam: o kit 50 é o da Prática, e o próximo preparo só confere.
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (30, 39, 134, 41)
    assert [m[0] for s in prepare(drum) for m in s.send] == [0xF0] * 4 + [0xC9, 0xF0]


def test_o_que_desfaz_vai_antes_de_mudar_a_bateria() -> None:
    for step in prepare(FakeTd07(kit=12)):
        for message in step.send:
            if message[0] == 0xC9:
                assert step.originals["kit"] == 12 - 1
                assert step.restore == (bytes.fromhex("C9 0B"),)
            elif message[7] == 0x12:
                assert step.originals[message[8:12].hex()] in (94, 95, 90)


def test_leitura_sem_resposta_ou_estragada_se_repete() -> None:
    lost = FakeTd07(lose_replies={1, 3})
    assert prepare(lost)[-1].done
    assert (lost.kit, lost.bow, lost.edge, lost.bell) == (50, 39, 134, 41)

    broken = FakeTd07(break_replies={0, 2})
    assert prepare(broken)[-1].done
    assert (broken.kit, broken.bow, broken.edge, broken.bell) == (50, 39, 134, 41)


def test_batida_e_resposta_atrasada_no_meio_nao_atrapalham() -> None:
    drum = FakeTd07(kit=12)
    late = drum.receive(bytes.fromhex("F0 41 10 00 00 00 75 11 03 62 4A 00 00 00 00 04 4D F7"))
    noise = [note_on(38), bytes.fromhex("F0 7E 7F 06 02 F7"), *late]
    assert prepare(drum, noise=noise)[-1].done
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (50, 39, 134, 41)


def test_sem_resposta_nenhuma_desiste_sem_mudar_nada() -> None:
    drum = FakeTd07(kit=12, lose_replies=set(range(100)))
    with pytest.raises(DrumSetupError) as exc:
        prepare(drum)
    assert exc.value.reason == "no_reply"
    assert len(drum.received) == 3
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (12, 94, 95, 90)


def test_timbre_que_nao_confere_e_escrito_de_novo_e_depois_desiste() -> None:
    once = FakeTd07(ignore_writes=1)
    assert prepare(once)[-1].done
    assert (once.bow, once.edge, once.bell) == (39, 134, 41)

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
    # As sete primeiras leituras são o kit e os timbres; a confirmação do kit se perde.
    drum = FakeTd07(kit=12, lose_replies=set(range(7, 100)))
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
    assert [m[0] for s in again for m in s.send] == [0xF0] * 4
    assert again[-1].restore == (bytes.fromhex("C9 0B"),)
    assert again[-1].originals == originals


def test_ja_no_kit_da_pratica_na_primeira_vez_nao_tem_volta() -> None:
    drum = FakeTd07(kit=50)
    last = prepare(drum)[-1]
    assert last.restore == ()
    assert "kit" not in last.originals
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (50, 39, 134, 41)


def test_guarda_o_timbre_de_antes_da_primeira_vez_e_o_kit_da_ultima() -> None:
    drum = FakeTd07(kit=12)
    first = prepare(drum)[-1].originals
    drum.kit = 30
    second = prepare(drum, first)[-1].originals
    assert first == {"kit": 11, "03624a00": 94, "03624b00": 95, "03624e00": 90}
    assert second == {**first, "kit": 29}


@pytest.mark.parametrize("kit", [12, 50])
def test_som_trocado_no_app_chega_a_bateria_ja_preparada(kit: int) -> None:
    """O clique mudou de 137 para 39 (#350): só ele é escrito, e o de antes do app continua
    guardado."""
    drum = FakeTd07(kit=12)
    first = prepare(drum)[-1].originals
    drum.kit, drum.bow = kit, 137
    again = prepare(drum, first)
    writes = [m for s in again for m in s.send if m[0] == 0xF0 and m[7] == 0x12]
    assert writes == [bytes.fromhex("F0 41 10 00 00 00 75 12 03 62 4A 00 00 00 02 07 48 F7")]
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (50, 39, 134, 41)
    assert again[-1].originals == first
    assert again[-1].restore == (bytes.fromhex("C9 0B"),)


@pytest.mark.parametrize("kit", [12, 50])
def test_bateria_ja_preparada_com_dois_sons_recebe_o_terceiro(kit: int) -> None:
    """Como a do teste da #346: os sons da #350 no CRASH 2, e o sino como veio de fábrica (#351)."""
    drum = FakeTd07(kit=kit)
    drum.bow, drum.edge = 39, 134
    before = {"kit": 11, "03624a00": 94, "03624b00": 95}
    steps = prepare(drum, before)
    writes = [m for s in steps for m in s.send if m[0] == 0xF0 and m[7] == 0x12]
    assert writes == [bytes.fromhex("F0 41 10 00 00 00 75 12 03 62 4E 00 00 00 02 09 42 F7")]
    assert (drum.kit, drum.bow, drum.edge, drum.bell) == (50, 39, 134, 41)
    # O sino de antes entra no que já estava guardado, sem trocar o do CRASH 2.
    assert steps[-1].originals == {**before, "03624e00": 90}
    assert steps[-1].restore == (bytes.fromhex("C9 0B"),)


def test_sysex_so_escreve_nos_enderecos_conferidos() -> None:
    """O fake recusa qualquer outro endereço; aqui, todos os caminhos juntos."""
    drums = [
        FakeTd07(),
        FakeTd07(program_change=False),
        FakeTd07(program_change=False, sysex_kit=False),
        FakeTd07(ignore_writes=100),
        FakeTd07(lose_replies=set(range(7, 100))),
    ]
    for drum in drums:
        with contextlib.suppress(DrumSetupError):
            prepare(drum)
        written = {m[8:12].hex() for m in drum.received if m[0] == 0xF0 and m[7] == 0x12}
        assert written <= {"00000000", "03624a00", "03624b00", "03624e00"}
