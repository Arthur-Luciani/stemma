"""Simula, fora do app, a busca de capa do Stemma (ADR 0025) e mostra onde ela desiste.

Usa o MESMO código do job (`app.pipeline.album`): mesma consulta, mesmo filtro de nota e artista,
mesma escolha do álbum, mesmo Cover Art Archive. Só acrescenta a impressão de cada etapa.

    cd backend
    uv run python ../scripts/capa_debug.py "Queen" "Bohemian Rhapsody"
    uv run python ../scripts/capa_debug.py "Queen" "Bohemian Rhapsody" --min-score 80
    uv run python ../scripts/capa_debug.py "Queen" "Bohemian Rhapsody" --salvar capa.jpg

Só precisa do grupo `api` (stdlib + o pacote `app`); não mexe no banco nem no STORAGE_ROOT.
"""

import argparse
import sys
import urllib.error
from pathlib import Path

from app.pipeline.album import (
    AlbumCovers,
    _is_studio_album,
    artist_matches,
    pick_release_group,
    releases_with_front,
)

MAX_LINHAS = 15


def main() -> int:
    try:
        return _main()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"\nFalha de rede ({exc}). O app trataria como 'não deu para buscar' e tentaria")
        print("de novo no Trocar capa. Rode outra vez.")
        return 2


def _main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("artista", help='como o app guarda: o do campo "artista" da sessão')
    ap.add_argument("titulo", help='o do campo "título" da sessão')
    ap.add_argument("--min-score", type=int, default=90, help="nota mínima (padrão do app: 90)")
    ap.add_argument("--linhas", type=int, default=MAX_LINHAS, help="gravações a mostrar")
    ap.add_argument("--salvar", metavar="ARQ", help="grava a capa de 250 px encontrada")
    args = ap.parse_args()

    album = AlbumCovers(min_score=args.min_score)
    artist, title = args.artista, args.titulo

    print(f"\n== 1. Busca de gravações (nota mínima {args.min_score}) ==")
    query = f'recording:"{title}" AND artist:"{artist}" AND primarytype:album AND status:official'
    print(f"consulta: {query}\n")
    data = album._musicbrainz("recording", {"query": query, "limit": "100", "fmt": "json"})
    recs = data.get("recordings") or []
    print(f"{len(recs)} gravações devolvidas (count total no servidor: {data.get('count')})")
    for rec in recs[: args.linhas]:
        score = int(rec.get("score") or 0)
        credits = rec.get("artist-credit") or []
        nome = "".join(str(c.get("name", "")) + str(c.get("joinphrase", "")) for c in credits)
        nota_ok = score >= args.min_score
        art_ok = artist_matches(artist, credits)
        estudio = sum(_is_studio_album(r) for r in rec.get("releases") or [])
        marca = "OK " if (nota_ok and art_ok and estudio) else "-- "
        motivo = []
        if not nota_ok:
            motivo.append("nota baixa")
        if not art_ok:
            motivo.append(f"artista não bate ({nome!r})")
        if nota_ok and art_ok and not estudio:
            motivo.append("sem álbum de estúdio oficial")
        print(
            f"  {marca}{score:3d}  {rec.get('title')!r} — {nome}  "
            f"[{estudio} álbum(ns) de estúdio / {len(rec.get('releases') or [])} lançamentos]"
            + (f"  <- {', '.join(motivo)}" if motivo else "")
        )
    if len(recs) > args.linhas:
        print(f"  ... (+{len(recs) - args.linhas}; use --linhas)")

    group = pick_release_group(data, artist, args.min_score)
    print(f"\nrelease group escolhido: {group or 'NENHUM -> o app fica com a thumb'}")
    if group is None:
        _sondar_sem_filtros(album, artist, title)
        return 1

    print("\n== 2. Lançamentos do disco ==")
    rel = album._musicbrainz("release", {"release-group": group, "limit": "100", "fmt": "json"})
    todos = rel.get("releases") or []
    com_capa = releases_with_front(rel)
    print(f"{len(todos)} lançamentos; {len(com_capa)} com capa frontal no CAA")
    print(f"https://musicbrainz.org/release-group/{group}")
    if not com_capa:
        print("-> o disco existe no MusicBrainz, mas ninguém subiu a capa no Cover Art Archive.")
        print("   (o app deixa a thumb; o conserto é subir a capa em coverartarchive.org)")
        return 1
    for r in com_capa:
        print(f"  {r.label:40s} https://musicbrainz.org/release/{r.id}")

    print("\n== 3. Cover Art Archive (capa principal do disco, 250 px) ==")
    img = album.front(f"group:{group}")
    if img is None:
        print("falhou (veja o aviso acima): rede, 404 ou imagem grande demais")
        return 1
    print(f"OK: {len(img)} bytes")
    if args.salvar:
        Path(args.salvar).write_bytes(img)
        print(f"gravada em {args.salvar}")
    return 0


def _sondar_sem_filtros(album: AlbumCovers, artist: str, title: str) -> None:
    """Quando o app desiste, repete a busca sem o filtro de álbum oficial para ver por quê."""
    print("\n== Sondagem: a mesma busca SEM primarytype/status (só para diagnóstico) ==")
    query = f'recording:"{title}" AND artist:"{artist}"'
    data = album._musicbrainz("recording", {"query": query, "limit": "25", "fmt": "json"})
    recs = data.get("recordings") or []
    if not recs:
        print("nada: o título ou o artista não batem com o MusicBrainz (grafia? 'feat.'? acento?)")
        print("-> tente outra grafia em https://musicbrainz.org/search?type=recording")
        return
    for rec in recs[:10]:
        credits = rec.get("artist-credit") or []
        nome = "".join(str(c.get("name", "")) + str(c.get("joinphrase", "")) for c in credits)
        tipos = sorted(
            {
                f"{(r.get('release-group') or {}).get('primary-type')}"
                f"{'+' + '/'.join((r.get('release-group') or {}).get('secondary-types') or []) if (r.get('release-group') or {}).get('secondary-types') else ''}"
                f":{r.get('status')}"
                for r in rec.get("releases") or []
            }
        )
        print(f"  {int(rec.get('score') or 0):3d}  {rec.get('title')!r} — {nome}")
        print(f"       artista bate: {artist_matches(artist, credits)} | tipos: {', '.join(tipos) or '—'}")


if __name__ == "__main__":
    sys.exit(main())
