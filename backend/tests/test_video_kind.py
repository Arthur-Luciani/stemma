import pytest

from app.domain.enums import VideoKind
from app.domain.video_kind import guess_video_kind


@pytest.mark.parametrize(
    ("title", "channel", "kind"),
    [
        # Áudio do álbum
        ("Owner of a Lonely Heart", "Yes - Topic", VideoKind.ALBUM),
        ("Owner of a Lonely Heart (2008 Remaster)", "Yes - Topic", VideoKind.ALBUM),
        ("Queen - Bohemian Rhapsody (Official Audio)", "Queen Official", VideoKind.ALBUM),
        ("Djavan - Oceano (Áudio Oficial)", "Djavan", VideoKind.ALBUM),
        ("Paul McCartney - Live and Let Die (Audio)", "Paul McCartney", VideoKind.ALBUM),
        ("Oasis - Live Forever (Official Lyric Video)", "Oasis", VideoKind.ALBUM),
        ("Radiohead - Creep [Lyrics]", "Some Lyrics Channel", VideoKind.ALBUM),
        ("Billie Eilish - bad guy (Official Visualizer)", "Billie Eilish", VideoKind.ALBUM),
        # Clipe oficial
        ("Yes - Owner Of A Lonely Heart (Official Music Video)", "Yes", VideoKind.CLIP),
        ("Queen - Bohemian Rhapsody (Official Video Remastered)", "Queen Official", VideoKind.CLIP),
        ("Anitta - Envolver (Clipe Oficial)", "Anitta", VideoKind.CLIP),
        ("BTS - Dynamite [MV]", "HYBE LABELS", VideoKind.CLIP),
        ("Rick Astley - Never Gonna Give You Up", "RickAstleyVEVO", VideoKind.CLIP),
        # Ao vivo
        ("Yes - Owner of a Lonely Heart (Live 2004)", "Yes", VideoKind.LIVE),
        ("Green Day – Basket Case (Live at Woodstock 1994)", "Green Day", VideoKind.LIVE),
        ("Nirvana - About A Girl (MTV Unplugged)", "Nirvana", VideoKind.LIVE),
        ("Marisa Monte - Ainda Bem (Ao Vivo)", "Marisa Monte", VideoKind.LIVE),
        ("Owner of a Lonely Heart (Live)", "Yes - Topic", VideoKind.LIVE),
        ("Metallica: Enter Sandman - Live", "Metallica", VideoKind.LIVE),
        # Cover
        ("Owner Of A Lonely Heart - drum cover", "Canal de bateria", VideoKind.COVER),
        ("Creep (Radiohead Cover)", "Postmodern Jukebox", VideoKind.COVER),
        ("Hallelujah cover by Fulano", "Fulano", VideoKind.COVER),
        ("Bohemian Rhapsody | Karaoke Version", "Sing King", VideoKind.COVER),
        ("Basket Case - Guitar Cover (Live)", "Fulano", VideoKind.COVER),
        # Sem pista: nem "Live" nem "Cover" do nome da música contam
        ("Bruce Springsteen - Cover Me", "Bruce Springsteen", VideoKind.OTHER),
        ("Paul McCartney - Live and Let Die", "Paul McCartney", VideoKind.OTHER),
        ("Owner of a lonely heart", None, VideoKind.OTHER),
    ],
)
def test_guess_video_kind(title: str, channel: str | None, kind: VideoKind) -> None:
    assert guess_video_kind(title, channel) is kind
