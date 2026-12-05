"""Compara separadores de stems nas suas músicas (issue #40).

Roda fora do Stemma, num ambiente próprio (ver README.md). Para cada música e cada
"receita", grava os 4 stems do app (voz, bateria, baixo, outros) lado a lado e anota
o tempo, o pico de VRAM e quanto do original se perde na soma dos stems.

    uv run bench.py "https://www.youtube.com/watch?v=..." musica.flac --trecho 3:10-4:10
"""

from __future__ import annotations

import argparse
import logging
import re
import shutil
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from audio_separator.separator import Separator

SR = 44100
STEMS = {"vocals": "voz", "drums": "bateria", "bass": "baixo", "other": "outros"}

# Modelos (nomes do `audio-separator --list_models`).
HTDEMUCS = "htdemucs.yaml"  # o que o Stemma usa hoje
HTDEMUCS_FT = "htdemucs_ft.yaml"  # um modelo afinado por stem (4x mais lento)
ROFORMER_SW = "BS-Roformer-SW.ckpt"  # BS-RoFormer de 6 stems (jarredou)
# Mel-RoFormer de voz (Kimberley Jensen): menos vazamento.
VOZ_KIM = "vocals_mel_band_roformer.ckpt"
# Mel-RoFormer de voz "fullness" (Gabox): voz mais cheia, com mais reverb e respiração.
VOZ_FV4 = "mel_band_roformer_vocals_fv4_gabox.ckpt"

log = logging.getLogger("sep-bench")

Stems = dict[str, np.ndarray]


# --- separação --------------------------------------------------------------------


class Runner:
    def __init__(self, modelos: Path) -> None:
        self.modelos = modelos

    def separar(self, modelo: str, entrada: Path, pasta: Path) -> Stems:
        """Roda um modelo e devolve {nome do stem em minúsculas: áudio (frames, 2)}."""
        pasta.mkdir(parents=True, exist_ok=True)
        sep = Separator(
            log_level=logging.WARNING,
            model_file_dir=str(self.modelos),
            output_dir=str(pasta),
            output_format="WAV",
            # Só reduz se passar de 0 dBFS: os stems precisam somar o original.
            normalization_threshold=1.0,
            sample_rate=SR,
            # Igual ao Stemma hoje (config.py): 1 shift, overlap 0,25.
            demucs_params={
                "segment_size": "Default",
                "shifts": 1,
                "overlap": 0.25,
                "segments_enabled": True,
            },
        )
        sep.load_model(model_filename=modelo)
        saidas = sep.separate(str(entrada))
        stems: Stems = {}
        for nome in saidas:
            arquivo = Path(nome) if Path(nome).is_absolute() else pasta / nome
            # O audio-separator nomeia "<arquivo>_(<Stem>)_<modelo>.wav".
            achado = re.search(r"_\(([^)]+)\)", arquivo.name)
            if achado is None:
                raise RuntimeError(f"Saída sem nome de stem: {arquivo.name}")
            stems[achado.group(1).lower()] = ler(arquivo)
        log.info("    %s → %s", modelo, ", ".join(sorted(stems)))
        return stems


def ler(arquivo: Path) -> np.ndarray:
    audio, sr = sf.read(arquivo, dtype="float32", always_2d=True)
    if sr != SR:
        raise RuntimeError(f"{arquivo.name} saiu a {sr} Hz (esperado {SR})")
    if audio.shape[1] == 1:
        audio = np.repeat(audio, 2, axis=1)
    return audio


def somar(*partes: np.ndarray) -> np.ndarray:
    n = max(p.shape[0] for p in partes)
    total = np.zeros((n, 2), dtype=np.float32)
    for p in partes:
        total[: p.shape[0]] += p
    return total


def resto_de(stems: Stems, *usados: str) -> list[np.ndarray]:
    """O que o modelo devolveu além dos stems usados (ex.: guitarra e piano → outros)."""
    return [a for nome, a in stems.items() if nome not in usados]


def instrumental_de(stems: Stems) -> np.ndarray:
    """A parte que não é voz de um modelo de 2 stems (o nome muda de modelo para modelo)."""
    outros = [a for nome, a in stems.items() if nome != "vocals"]
    if "vocals" not in stems or len(outros) != 1:
        raise RuntimeError(f"Esperava voz + 1 stem, veio: {sorted(stems)}")
    return outros[0]


# --- receitas ---------------------------------------------------------------------

Receita = Callable[[Runner, Path, Path], Stems]


def demucs(modelo: str) -> Receita:
    def rodar(r: Runner, mix: Path, tmp: Path) -> Stems:
        s = r.separar(modelo, mix, tmp / "demucs")
        return {k: s[k] for k in STEMS}

    return rodar


def sw(r: Runner, mix: Path, tmp: Path) -> Stems:
    s = r.separar(ROFORMER_SW, mix, tmp / "sw")
    outros = somar(s["other"], *resto_de(s, *STEMS))  # guitarra + piano voltam para "outros"
    return {"vocals": s["vocals"], "drums": s["drums"], "bass": s["bass"], "other": outros}


def voz_e_depois(modelo_voz: str, resto: Receita) -> Receita:
    """Tira a voz com um RoFormer e separa o instrumental com outra receita."""

    def rodar(r: Runner, mix: Path, tmp: Path) -> Stems:
        v = r.separar(modelo_voz, mix, tmp / "voz")
        inst_wav = tmp / "instrumental.wav"
        sf.write(inst_wav, instrumental_de(v), SR, subtype="FLOAT")
        s = resto(r, inst_wav, tmp / "resto")
        # A "voz" que a 2ª etapa ainda achar no instrumental é vazamento: fica em "outros".
        return {
            "vocals": v["vocals"],
            "drums": s["drums"],
            "bass": s["bass"],
            "other": somar(s["other"], s["vocals"]),
        }

    return rodar


@dataclass(frozen=True)
class Info:
    nome: str
    descricao: str
    rodar: Receita


RECEITAS = [
    Info("1-atual", "htdemucs, como o Stemma faz hoje", demucs(HTDEMUCS)),
    Info("2-demucs-ft", "htdemucs_ft (afinado por stem)", demucs(HTDEMUCS_FT)),
    Info("3-roformer-sw", "BS-RoFormer SW (6 stems → 4)", sw),
    Info("4-voz-kim+sw", "voz Mel-RoFormer Kim, resto BS-RoFormer SW", voz_e_depois(VOZ_KIM, sw)),
    Info(
        "5-voz-fv4+sw",
        "voz Mel-RoFormer FV4 (cheia), resto BS-RoFormer SW",
        voz_e_depois(VOZ_FV4, sw),
    ),
    Info(
        "6-voz-kim+demucs-ft",
        "voz Mel-RoFormer Kim, resto htdemucs_ft",
        voz_e_depois(VOZ_KIM, demucs(HTDEMUCS_FT)),
    ),
]


# --- fontes -----------------------------------------------------------------------


def baixar(url: str, pasta: Path) -> Path:
    pasta.mkdir(parents=True, exist_ok=True)
    cmd = [
        sys.executable, "-m", "yt_dlp", "--format", "bestaudio/best", "--no-playlist",
        "--output", str(pasta / "%(title).60B [%(id)s].%(ext)s"),
        "--print", "after_move:filepath", "--quiet", "--no-warnings", "--", url,
    ]  # fmt: skip
    feito = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", check=False)
    if feito.returncode != 0:
        raise RuntimeError(f"yt-dlp falhou: {feito.stderr.strip()[-500:]}")
    return Path(feito.stdout.strip().splitlines()[-1])


def preparar(fonte: Path, destino: Path, ffmpeg: str, trecho: tuple[float, float] | None) -> None:
    """O mesmo ponto de partida para todas as receitas: WAV 44,1 kHz estéreo."""
    destino.parent.mkdir(parents=True, exist_ok=True)
    corte = ["-ss", str(trecho[0]), "-to", str(trecho[1])] if trecho else []
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", *corte, "-i", str(fonte),
           "-vn", "-ac", "2", "-ar", str(SR), "-c:a", "pcm_f32le", str(destino)]  # fmt: skip
    subprocess.run(cmd, check=True)


def segundos(texto: str) -> float:
    partes = [float(p) for p in texto.split(":")]
    total = 0.0
    for p in partes:
        total = total * 60 + p
    return total


def ler_trecho(texto: str | None) -> tuple[float, float] | None:
    if not texto:
        return None
    inicio, _, fim = texto.partition("-")
    return segundos(inicio), segundos(fim)


def nome_de(fonte: Path) -> str:
    return re.sub(r'[<>:"/\\|?*]+', "_", fonte.stem).strip() or "musica"


# --- medição ----------------------------------------------------------------------


def perda_na_soma_db(mix: np.ndarray, stems: Stems) -> float:
    """Energia de (original - soma dos stems) relativa ao original. Mais negativo = melhor."""
    soma = somar(*stems.values())[: mix.shape[0]]
    resto = mix[: soma.shape[0]] - soma
    return float(10 * np.log10((resto**2).sum() / max((mix**2).sum(), 1e-12) + 1e-12))


@dataclass
class Resultado:
    musica: str
    receita: str
    segundos: float | None = None
    vram_mb: float | None = None
    perda_db: float | None = None
    erro: str | None = None


def rodar_receita(r: Runner, info: Info, mix_wav: Path, pasta: Path, musica: str) -> Resultado:
    res = Resultado(musica, info.nome)
    tmp = pasta / "_passos"
    shutil.rmtree(tmp, ignore_errors=True)
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.reset_peak_memory_stats()
    inicio = time.perf_counter()
    try:
        stems = info.rodar(r, mix_wav, tmp)
    except Exception as exc:  # um modelo que falha (ex.: sem VRAM) não derruba os outros
        log.exception("  %s falhou", info.nome)
        res.erro = str(exc).splitlines()[0][:200]
        return res
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    res.segundos = time.perf_counter() - inicio
    if torch.cuda.is_available():
        res.vram_mb = torch.cuda.max_memory_allocated() / 2**20
    mix = ler(mix_wav)
    res.perda_db = perda_na_soma_db(mix, stems)
    for chave, rotulo in STEMS.items():
        audio = stems[chave][: mix.shape[0]]
        sf.write(pasta / f"{rotulo}.wav", audio, SR, subtype="FLOAT")
    return res


def tabela(resultados: list[Resultado]) -> str:
    linhas = [
        "| Música | Receita | Tempo | VRAM pico | Perda na soma |",
        "|---|---|---|---|---|",
    ]
    for r in resultados:
        if r.erro:
            linhas.append(f"| {r.musica} | {r.receita} | falhou: {r.erro} | | |")
            continue
        vram = f"{r.vram_mb:.0f} MB" if r.vram_mb is not None else "—"
        linhas.append(
            f"| {r.musica} | {r.receita} | {r.segundos:.0f} s | {vram} | {r.perda_db:.1f} dB |"
        )
    return "\n".join(linhas) + "\n"


# --- main -------------------------------------------------------------------------


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("fontes", nargs="+", help="links do YouTube ou arquivos de áudio")
    ap.add_argument("--trecho", help="só um pedaço de cada música, ex.: 3:10-4:10")
    ap.add_argument(
        "--receitas",
        help="números das receitas, ex.: 1,3,4 (padrão: todas)\n"
        + "\n".join(f"  {i.nome}: {i.descricao}" for i in RECEITAS),
    )
    ap.add_argument("--saida", type=Path, default=Path("saida"))
    ap.add_argument("--modelos", type=Path, default=Path("modelos"), help="cache dos pesos")
    ap.add_argument("--ffmpeg", default="ffmpeg")
    args = ap.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if shutil.which(args.ffmpeg) is None:
        log.error("ffmpeg não encontrado (%s). Instale ou passe --ffmpeg.", args.ffmpeg)
        return 2
    if torch.cuda.is_available():
        log.info("torch %s, GPU: %s", torch.__version__, torch.cuda.get_device_name(0))
    else:
        log.warning("torch %s SEM CUDA: vai rodar na CPU e demorar muito.", torch.__version__)

    escolhidas = RECEITAS
    if args.receitas:
        numeros = {n.strip() for n in args.receitas.split(",")}
        escolhidas = [i for i in RECEITAS if i.nome.split("-", 1)[0] in numeros]
    trecho = ler_trecho(args.trecho)
    runner = Runner(args.modelos.resolve())
    resultados: list[Resultado] = []

    for fonte_txt in args.fontes:
        if re.match(r"https?://", fonte_txt):
            log.info("Baixando %s", fonte_txt)
            fonte = baixar(fonte_txt, args.saida / "_fontes")
        else:
            fonte = Path(fonte_txt)
        musica = nome_de(fonte)
        pasta = args.saida / musica
        mix_wav = pasta / "original.wav"
        preparar(fonte, mix_wav, args.ffmpeg, trecho)
        log.info("== %s", musica)
        for info in escolhidas:
            log.info("  %s: %s", info.nome, info.descricao)
            res = rodar_receita(runner, info, mix_wav, pasta / info.nome, musica)
            resultados.append(res)
            if res.erro is None:
                log.info("    %.0f s, perda na soma %.1f dB", res.segundos, res.perda_db)

    texto = tabela(resultados)
    (args.saida / "resultados.md").write_text(texto, encoding="utf-8")
    log.info("\n%s", texto)
    return 0


if __name__ == "__main__":
    sys.exit(main())
