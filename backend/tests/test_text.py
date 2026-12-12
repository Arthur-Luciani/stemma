import pytest

from app.domain.text import clean_search_title, normalize_artist, normalize_text, search_tokens


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Queen", "queen"),
        ("Queen Official", "queen"),
        ("RihannaVEVO", "rihannavevo"),
        ("Rihanna VEVO", "rihanna"),
        ("Legião Urbana", "legiao urbana"),
        ("Daft Punk - Topic", "daft punk"),
        ("  Os   Mutantes ", "os mutantes"),
        ("", ""),
        (None, ""),
    ],
)
def test_normalize_artist(raw: str | None, expected: str) -> None:
    assert normalize_artist(raw) == expected


def test_normalize_text_remove_ruido_de_titulo() -> None:
    assert normalize_text("Bohemian Rhapsody (Official Video) [Remastered 2011]") == (
        "bohemian rhapsody"
    )
    assert normalize_text("Get Lucky feat. Pharrell Williams") == "get lucky"


def test_search_tokens_tira_acento_sem_remover_palavras() -> None:
    assert search_tokens("Canção Remastered — Ao Vivo!") == "cancao remastered ao vivo"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Mama (2007 Remaster)", "Mama"),
        ("Mama - 2007 Remaster", "Mama"),
        ("Mama - Remastered 2009", "Mama"),
        ("Mama [Official Audio]", "Mama"),
        ("Muffin Man (Live)", "Muffin Man"),
        ("Muffin Man - Live at the Roxy", "Muffin Man"),
        ("(I Can't Get No) Satisfaction", "(I Can't Get No) Satisfaction"),
        ("Mama (Official Video) (HD)", "Mama"),
        ("(Live)", "(Live)"),
        ("  Time   ", "Time"),
        ("", ""),
        (None, ""),
    ],
)
def test_clean_search_title(raw: str | None, expected: str) -> None:
    assert clean_search_title(raw) == expected
