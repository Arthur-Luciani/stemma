"""Capa gerada da música (ADR 0025): determinística pelo nº, nos 10 estilos."""

import hashlib
import json
import math
import re
import uuid
from pathlib import Path

import pytest

from app.config import REPO_DIR
from app.domain.covers import GENERATED_STYLES, SEED_MAX, SEED_MIN, STEM_LED_RGB, auto_seed
from app.domain.enums import STEMS
from app.pipeline.generated_cover import (
    PANEL_SIZE,
    StemEnergy,
    generate_cover,
    generate_grid,
    load_energy,
    style_name,
)
from app.storage import Storage

WINDOWS = 64


def _prog(x: float) -> list[float]:
    """Energia de uma música "prog" (intro de violão, meio calmo, final grande)."""

    def ramp(a: float, b: float) -> float:
        return max(0.0, min(1.0, (x - a) / (b - a)))

    def wob(f: float, p: float) -> float:
        return 0.5 + 0.5 * math.sin(x * f + p)

    band = ramp(0.08, 0.14) * (0.35 if 0.52 < x < 0.66 else 1)
    return [
        band * (0.55 + 0.35 * wob(19, 0.4)),
        band * (0.6 + 0.3 * wob(53, 1.5)),
        band * (0.7 + 0.2 * wob(29, 0.2)),
        0.5 + 0.3 * wob(11, 2) + 0.2 * ramp(0.85, 1),
    ]


@pytest.fixture(scope="module")
def energy() -> StemEnergy:
    columns = [_prog(i / (WINDOWS - 1)) for i in range(WINDOWS)]
    return StemEnergy([[c[s] for c in columns] for s in range(4)])


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:12]


@pytest.mark.parametrize("style", range(len(GENERATED_STYLES)))
def test_mesmo_numero_mesma_grade_em_cada_estilo(energy: StemEnergy, style: int) -> None:
    first = generate_cover(energy, 4821, style=style)
    again = generate_cover(energy, 4821, style=style)

    assert first == again
    assert len(first.icon) == 16 * 16 * 3
    assert len(first.panel) == PANEL_SIZE * PANEL_SIZE * 3
    # Desenha alguma coisa (nem tudo apagado).
    assert any(first.panel)


def test_estilos_desenham_grades_diferentes(energy: StemEnergy) -> None:
    panels = {generate_grid(energy, 4821, 48, style=s) for s in range(len(GENERATED_STYLES))}

    assert len(panels) == len(GENERATED_STYLES)


# Impressões digitais congeladas: pegam qualquer mudança acidental no gerador (a mesma
# música com o mesmo nº tem de continuar dando a mesma capa depois de atualizar o app).
FROZEN = {
    317: "2a9c22fc9b33",
    4821: "2ad60aa1b25e",
    9999: "eafb6dbe42d6",
}


@pytest.mark.parametrize("seed", sorted(FROZEN))
def test_grade_congelada(energy: StemEnergy, seed: int) -> None:
    cover = generate_cover(energy, seed)
    assert _digest(cover.icon + cover.panel) == FROZEN[seed]


def test_numero_diferente_muda_a_capa(energy: StemEnergy) -> None:
    covers = {generate_cover(energy, seed).panel for seed in range(1, 30)}

    assert len(covers) > 20


def test_nome_do_estilo_sai_do_numero() -> None:
    names = {style_name(seed) for seed in range(SEED_MIN, 400)}

    assert names == set(GENERATED_STYLES)
    assert style_name(4821) == style_name(4821)


@pytest.mark.parametrize("seed", [0, -3, SEED_MAX + 1])
def test_numero_fora_da_faixa(energy: StemEnergy, seed: int) -> None:
    with pytest.raises(ValueError):
        generate_grid(energy, seed, 16)


def test_musica_em_silencio_nao_quebra() -> None:
    silent = StemEnergy.from_peaks([[0.0] * 100 for _ in STEMS])

    for style in range(len(GENERATED_STYLES)):
        assert len(generate_grid(silent, 1, 16, style=style)) == 16 * 16 * 3


def test_energia_e_relativa_ao_stem_mais_forte() -> None:
    loud = [0.8] * 1600
    quiet = [0.2] * 1600
    energy = StemEnergy.from_peaks([loud, quiet, quiet, [0.0] * 1600])

    assert energy.at(0.5) == pytest.approx([1.0, 0.25, 0.25, 0.0])


def test_numero_automatico_e_estavel() -> None:
    session_id = uuid.UUID("00000000-0000-4000-8000-000000000001")

    assert auto_seed(session_id) == auto_seed(session_id)
    assert SEED_MIN <= auto_seed(session_id) <= SEED_MAX


def test_le_a_energia_dos_peaks(tmp_path: Path) -> None:
    storage = Storage(tmp_path)
    session_id = uuid.uuid4()
    assert load_energy(storage, session_id) is None
    for stem in STEMS:
        path = storage.resolve(Storage.stem_peaks(session_id, stem.value))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"duration_s": 1, "peaks": [0.5] * 200}))

    energy = load_energy(storage, session_id)

    assert energy is not None and energy.at(0.3) == pytest.approx([1.0] * 4)


def test_cores_dos_stems_iguais_as_do_tema_escuro() -> None:
    css = (REPO_DIR / "frontend" / "src" / "styles" / "tokens.css").read_text(encoding="utf-8")
    dark = css[css.index("[data-theme='dark']") :]
    for stem, rgb in STEM_LED_RGB.items():
        match = re.search(rf"--stem-{stem.value}:\s*#([0-9a-fA-F]{{6}})", dark)
        assert match is not None, stem
        assert bytes.fromhex(match.group(1)) == bytes(rgb), stem
