"""Comandos de manutenção:

- `uv run python -m app.cli cleanup [--dry-run]`
- `uv run python -m app.cli backup --dest <arquivo>` / `restore --src <arquivo>` (usados pelo
  `deploy/update.ps1`)
- `uv run python -m app.cli prune-backups [--dry-run]`: mantém os `BACKUPS_KEEP` backups mais
  novos (usado pelo `deploy/update.ps1` no fim de uma atualização bem-sucedida)
- `uv run python -m app.cli update-result --state succeeded|failed [--message <texto>]` (usado
  pela tarefa agendada no fim da atualização pelo app, ADR 0015)
- `uv run python -m app.cli update-target`: imprime a versão escolhida pelo app (`1.5.1`) da
  atualização em andamento; sai com 1 se não houver (a tarefa instala exatamente essa)
- `uv run python -m app.cli ytdlp-begin`: início da tarefa do yt-dlp (ADR 0016); imprime
  `run|<versão atual>|<versão alvo>` ou `skip|<motivo>`
- `uv run python -m app.cli ytdlp-result --state succeeded|failed [--message <texto>]`
- `uv run python -m app.cli covers [--dry-run] [--limit N]`: capa em LED para as sessões sem
  capa (baixa só a thumb de novo; ADR 0021)
"""

import argparse
import logging
import sys
from pathlib import Path

from app.config import Settings, get_settings
from app.db.engine import make_engine, make_sessionmaker
from app.db.types import utcnow
from app.domain.enums import UpdateComponent, UpdateState
from app.domain.errors import AppError
from app.logging_setup import configure_logging
from app.pipeline.audio import Ffmpeg
from app.pipeline.download import YtDlpClient
from app.pipeline.updater import UpdateTask, YtDlpReleases
from app.services.backup import backup_database, restore_database
from app.services.cleanup import CleanupService
from app.services.covers import CoverBackfillService
from app.services.retention import prune_backups
from app.services.system_update import record_update_result
from app.services.update_guard import is_running, latest_update
from app.services.ytdlp_update import YtDlpUpdateService, record_ytdlp_result
from app.storage import Storage

logger = logging.getLogger("app.cli")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Manutenção do Stemma")
    commands = parser.add_subparsers(dest="command", required=True)
    cleanup = commands.add_parser("cleanup", help="remove arquivos órfãos do STORAGE_ROOT")
    cleanup.add_argument("--dry-run", action="store_true", help="só lista o que seria removido")
    cleanup.add_argument(
        "--min-age-minutes",
        type=float,
        default=60,
        help="só remove o que está parado há pelo menos isso (padrão 60; seguro com o app no ar)",
    )
    backup = commands.add_parser("backup", help="copia o banco SQLite (API de backup)")
    backup.add_argument("--dest", type=Path, required=True, help="arquivo de destino (novo)")
    restore = commands.add_parser("restore", help="sobrescreve o banco com um backup (app parado)")
    restore.add_argument("--src", type=Path, required=True, help="arquivo de backup")
    prune = commands.add_parser(
        "prune-backups", help="apaga os backups do banco além dos BACKUPS_KEEP mais novos"
    )
    prune.add_argument("--dry-run", action="store_true", help="só lista o que seria removido")
    commands.add_parser("update-target", help="versão da atualização em andamento")
    result = commands.add_parser(
        "update-result", help="grava o resultado da atualização pedida pelo app"
    )
    result.add_argument(
        "--state", required=True, choices=[UpdateState.SUCCEEDED, UpdateState.FAILED]
    )
    result.add_argument("--message", default=None, help="motivo da falha (PT-BR)")
    commands.add_parser("ytdlp-begin", help="decide se a tarefa do yt-dlp atualiza, e para qual")
    ytdlp_result = commands.add_parser(
        "ytdlp-result", help="grava o resultado da atualização do yt-dlp"
    )
    ytdlp_result.add_argument(
        "--state", required=True, choices=[UpdateState.SUCCEEDED, UpdateState.FAILED]
    )
    ytdlp_result.add_argument("--message", default=None, help="motivo da falha (PT-BR)")
    covers = commands.add_parser(
        "covers", help="gera a capa em LED das sessões sem capa (baixa só a thumb)"
    )
    covers.add_argument("--dry-run", action="store_true", help="só lista as sessões sem capa")
    covers.add_argument("--limit", type=int, default=None, help="no máximo N sessões")
    args = parser.parse_args(argv)

    settings = get_settings()
    configure_logging(settings.log_level)
    try:
        if args.command == "backup":
            backup_database(settings.database_url, args.dest)
            return 0
        if args.command == "restore":
            restore_database(settings.database_url, args.src)
            return 0
        if args.command == "prune-backups":
            return _prune_backups(settings, dry_run=args.dry_run)
        if args.command == "update-target":
            return _update_target(settings.database_url)
        if args.command == "update-result":
            return _update_result(settings.database_url, UpdateState(args.state), args.message)
        if args.command == "ytdlp-begin":
            return _ytdlp_begin(settings)
        if args.command == "covers":
            return _covers(settings, dry_run=args.dry_run, limit=args.limit)
        if args.command == "ytdlp-result":
            return _ytdlp_result(settings.database_url, UpdateState(args.state), args.message)
    except AppError as exc:
        logger.error("%s", exc.message)
        return 1
    return _cleanup(settings, args)


def _update_target(database_url: str) -> int:
    engine = make_engine(database_url)
    try:
        with make_sessionmaker(engine)() as db:
            run = latest_update(db, UpdateComponent.APP)
            if not is_running(run, utcnow()):
                logger.error("Nenhuma atualização em andamento")
                return 1
            assert run is not None
            # stdout: lido pelo motor (Invoke-StemmaAppUpdate); o log vai para o stderr.
            sys.stdout.write(f"{run.target_version}\n")
    finally:
        engine.dispose()
    return 0


def _update_result(database_url: str, state: UpdateState, message: str | None) -> int:
    engine = make_engine(database_url)
    try:
        with make_sessionmaker(engine)() as db:
            record_update_result(db, state, message)
    finally:
        engine.dispose()
    return 0


def _ytdlp_begin(settings: Settings) -> int:
    engine = make_engine(settings.database_url)
    try:
        with make_sessionmaker(engine)() as db:
            service = YtDlpUpdateService(
                db,
                YtDlpReleases(ttl_s=settings.ytdlp_check_ttl_s, url=settings.ytdlp_releases_url),
                UpdateTask(settings.schtasks_bin, settings.ytdlp_update_task),
            )
            start = service.begin_task()
    finally:
        engine.dispose()
    # stdout: lido pelo motor (Invoke-StemmaYtDlpUpdate); o log vai para o stderr.
    if start.target is None:
        logger.info("Atualização do yt-dlp pulada: %s", start.skip_reason)
        sys.stdout.write(f"skip|{start.skip_reason}\n")
    else:
        sys.stdout.write(f"run|{start.from_version}|{start.target}\n")
    return 0


def _ytdlp_result(database_url: str, state: UpdateState, message: str | None) -> int:
    engine = make_engine(database_url)
    try:
        with make_sessionmaker(engine)() as db:
            record_ytdlp_result(db, state, message)
    finally:
        engine.dispose()
    return 0


def _covers(settings: Settings, *, dry_run: bool, limit: int | None) -> int:
    fetcher = YtDlpClient(
        js_runtimes=settings.ytdlp_js_runtime,
        cookie_file=settings.ytdlp_cookie_file,
        timeout=settings.download_timeout_s,
    )
    ffmpeg = Ffmpeg(settings.ffmpeg_bin, settings.ffmpeg_timeout_s)
    engine = make_engine(settings.database_url)
    try:
        with make_sessionmaker(engine)() as db:
            report = CoverBackfillService(db, Storage(settings.storage_root), fetcher, ffmpeg).run(
                dry_run=dry_run, limit=limit
            )
    finally:
        engine.dispose()
    if dry_run:
        logger.info("%d sessões sem capa: %s", len(report.pending), " ".join(report.pending))
        return 0
    logger.info(
        "Capas geradas: %d · sem thumb: %d · falharam: %d",
        len(report.generated),
        len(report.missing),
        len(report.failed),
    )
    if report.failed:
        logger.info("Falharam (rode de novo mais tarde): %s", " ".join(report.failed))
    return 0


def _prune_backups(settings: Settings, *, dry_run: bool) -> int:
    report = prune_backups(Storage(settings.storage_root), settings.backups_keep, dry_run=dry_run)
    verb = "Seriam removidos" if dry_run else "Removidos"
    logger.info(
        "%s %d backups (%.1f MB), ficam os %d mais novos",
        verb,
        len(report.removed),
        report.freed_bytes / 1_000_000,
        settings.backups_keep,
    )
    for rel in report.removed:
        logger.info("  %s", rel)
    return 0


def _cleanup(settings: Settings, args: argparse.Namespace) -> int:
    storage_root = settings.storage_root
    engine = make_engine(settings.database_url)
    try:
        with make_sessionmaker(engine)() as db:
            report = CleanupService(
                db,
                Storage(storage_root),
                exports_keep=settings.exports_keep,
                backups_keep=settings.backups_keep,
            ).run(dry_run=args.dry_run, min_age_s=args.min_age_minutes * 60)
    finally:
        engine.dispose()

    verb = "Seriam removidos" if args.dry_run else "Removidos"
    logger.info(
        "%s %d itens (%.1f MB) de %s",
        verb,
        len(report.removed),
        report.freed_bytes / 1_000_000,
        storage_root,
    )
    for rel in report.removed:
        logger.info("  %s", rel)
    return 0


if __name__ == "__main__":
    sys.exit(main())
