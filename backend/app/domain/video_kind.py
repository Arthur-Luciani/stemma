"""Etiqueta do tipo de vídeo nos resultados da busca (#79): regra pura, só título e canal.

É uma estimativa para ajudar a escolher (o clipe às vezes tem intro e efeitos; o ao vivo e o
cover não são a gravação de estúdio). A ordem importa: um cover ao vivo é cover; um áudio de
canal "Topic" com "(Live)" é ao vivo; um clipe remasterizado é clipe. Sem pista, `OTHER`.
"""

import re

from app.domain.enums import VideoKind

_BRACKETS_RE = re.compile(r"[\(\[]([^\)\]]*)[\)\]]")

# "cover" só como marca: entre parênteses, no fim, antes de um separador ou depois de um
# instrumento. Assim "Cover Me" (Springsteen) não vira cover.
_COVER_RE = re.compile(
    r"\bcover\b\s*(?:$|[-–—|:]|by\b|de\b|por\b)"
    r"|\b(?:drum|guitar|bass|piano|vocal|acoustic|violin|sax|ukulele|bateria|guitarra|baixo|"
    r"violão|violao|teclado)\s+cover\b"
    r"|\bkaraok[eê]\b",
    re.IGNORECASE,
)
_COVER_BRACKET_RE = re.compile(r"\bcover\b", re.IGNORECASE)

# "Live" só como marca: "Live at/in/from", "(Live)", "Música - Live", "Live 2004"; "Live and Let
# Die" e "Live Forever" ficam de fora, mesmo depois do "Artista - ".
_LIVE_RE = re.compile(
    r"\blive\s+(?:at|in|from|on|@)\b|\blive\s*['\u2019]?\d{2,4}\b|[-–—|:]\s*live\s*(?:$|[-–—|,(\[])"
    r"|\bao\s+vivo\b|\ben\s+vivo\b|\bunplugged\b|\bmtv\s+acoustic\b",
    re.IGNORECASE,
)
_LIVE_BRACKET_RE = re.compile(r"\b(?:live|ao\s+vivo|en\s+vivo|unplugged|concert|show)\b", re.I)

_ALBUM_RE = re.compile(
    r"\bofficial\s+audio\b|\b[áa]udio\s+oficial\b|\blyric(?:s)?(?:\s+video)?\b|\bletra\b"
    r"|\bvisuali[sz]er\b|\bremaster(?:ed)?\b|\balbum\s+version\b",
    re.IGNORECASE,
)
_ALBUM_BRACKET_RE = re.compile(r"^\s*(?:audio|áudio)\s*$", re.IGNORECASE)
_TOPIC_CHANNEL_RE = re.compile(r"\s-\s*topic\s*$", re.IGNORECASE)

_CLIP_RE = re.compile(
    r"\bofficial\s+(?:music\s+)?video\b|\bmusic\s+video\b|\bv[íi]deo\s*clipe\b|\bclipe\b"
    r"|\bv[íi]deo\s+oficial\b|\bofficial\s+mv\b|\bmv\b",
    re.IGNORECASE,
)
_VEVO_CHANNEL_RE = re.compile(r"vevo\s*$", re.IGNORECASE)


def guess_video_kind(title: str, channel: str | None) -> VideoKind:
    channel = channel or ""
    brackets = _BRACKETS_RE.findall(title)
    if _COVER_RE.search(title) or any(_COVER_BRACKET_RE.search(b) for b in brackets):
        return VideoKind.COVER
    if _LIVE_RE.search(title) or any(_LIVE_BRACKET_RE.search(b) for b in brackets):
        return VideoKind.LIVE
    # Canal "Topic" é o áudio do álbum que a gravadora sobe; "(Official Video Remastered)" é
    # clipe, mesmo com "remaster".
    if _TOPIC_CHANNEL_RE.search(channel):
        return VideoKind.ALBUM
    if _CLIP_RE.search(title):
        return VideoKind.CLIP
    if _ALBUM_RE.search(title) or any(_ALBUM_BRACKET_RE.search(b) for b in brackets):
        return VideoKind.ALBUM
    if _VEVO_CHANNEL_RE.search(channel):
        return VideoKind.CLIP
    return VideoKind.OTHER
