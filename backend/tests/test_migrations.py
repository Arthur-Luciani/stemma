from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import String, text

from app.config import Settings
from app.db.engine import make_engine
from app.db.models import Base


def test_migrations_batem_com_os_models(migrated: Settings) -> None:
    engine = make_engine(migrated.database_url)
    try:
        with engine.connect() as conn:
            context = MigrationContext.configure(conn, opts={"compare_type": True})
            diff = compare_metadata(context, Base.metadata)
    finally:
        engine.dispose()

    assert diff == [], f"Models divergem das migrations; gere uma nova migration: {diff}"


def test_pragmas_do_sqlite(migrated: Settings) -> None:
    engine = make_engine(migrated.database_url)
    try:
        with engine.connect() as conn:
            assert conn.execute(text("PRAGMA journal_mode")).scalar() == "wal"
            assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1
            assert conn.execute(text("PRAGMA busy_timeout")).scalar() == 5000
    finally:
        engine.dispose()


def test_baseline_semeia_contador_de_codigo(migrated: Settings) -> None:
    engine = make_engine(migrated.database_url)
    try:
        with engine.connect() as conn:
            value = conn.execute(
                text("SELECT value FROM counters WHERE name = 'session_code'")
            ).scalar()
    finally:
        engine.dispose()

    assert value == 0


def _rebuild_sessions_table(database_url: str, *, foreign_keys: bool) -> int:
    """Recria `sessions` como uma migration em batch faria; devolve quantos eventos sobraram."""
    engine = make_engine(database_url, foreign_keys=foreign_keys)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO sessions (id, code, source_url, artist, title, artist_key,"
                    " search_key, state, progress, created_at, updated_at) VALUES"
                    " ('a1', 'ST-001', 'u', 'a', 't', 'a', 'a', 'draft', 0, '2026-01-01',"
                    " '2026-01-01')"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO session_events (session_id, type, payload, created_at)"
                    " VALUES ('a1', 'created', '{}', '2026-01-01')"
                )
            )
        with engine.begin() as conn:
            ops = Operations(MigrationContext.configure(conn))
            with ops.batch_alter_table("sessions", recreate="always") as batch:
                batch.alter_column("title", existing_type=String(200), type_=String(300))
        with engine.connect() as conn:
            return int(conn.execute(text("SELECT count(*) FROM session_events")).scalar_one())
    finally:
        engine.dispose()


def test_batch_com_fks_desligadas_preserva_filhos(migrated: Settings) -> None:
    # Como o env.py roda as migrations.
    assert _rebuild_sessions_table(migrated.database_url, foreign_keys=False) == 1


def test_batch_com_fks_ligadas_apagaria_filhos(migrated: Settings) -> None:
    # Controle: prova que o teste acima detecta o problema.
    assert _rebuild_sessions_table(migrated.database_url, foreign_keys=True) == 0


def test_0005_converte_presets_dos_exports_e_semeia_a_tabela(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0004")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO sessions (id, code, source_url, artist, title, artist_key,"
                    " search_key, state, progress, created_at, updated_at) VALUES"
                    " ('a1', 'ST-001', 'u', 'a', 't', 'a', 'a', 'ready', 0, '2026-01-01',"
                    " '2026-01-01')"
                )
            )
            stems = '{"vocals": {"volume": 100, "pan": 0, "mute": false, "solo": false}}'
            for i, preset in enumerate(("no_vocals", "custom", None)):
                conn.execute(
                    text(
                        "INSERT INTO exports (id, session_id, format, preset, levels, state,"
                        " progress, created_at, updated_at) VALUES (:id, 'a1', 'wav', :preset,"
                        " :levels, 'done', 100, '2026-01-01', '2026-01-01')"
                    ),
                    {"id": f"e{i}", "preset": preset, "levels": stems},
                )
            conn.execute(
                text(
                    "INSERT INTO mix_states (session_id, stems, preset, updated_at)"
                    " VALUES ('a1', :levels, 'no_vocals', '2026-01-01')"
                ),
                {"levels": stems},
            )
    finally:
        engine.dispose()

    command.upgrade(config, "0005")

    engine = make_engine(settings.database_url)
    try:
        with engine.connect() as conn:
            exports = conn.execute(text("SELECT id, preset FROM exports ORDER BY id")).all()
            presets = (
                conn.execute(text("SELECT name FROM mix_presets ORDER BY position")).scalars().all()
            )
            mix_columns = [r[1] for r in conn.execute(text("PRAGMA table_info(mix_states)"))]
            mixes = conn.execute(text("SELECT count(*) FROM mix_states")).scalar_one()
    finally:
        engine.dispose()

    assert [tuple(r) for r in exports] == [("e0", "Sem voz"), ("e1", "Personalizado"), ("e2", None)]
    assert list(presets) == ["Original", "Sem voz", "Sem bateria", "Sem baixo", "Só voz"]
    assert "preset" not in mix_columns
    assert mixes == 1


def test_0005_downgrade_volta_o_enum(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "head")
    command.downgrade(config, "0004")
    command.upgrade(config, "head")


def test_0006_marca_so_os_de_fabrica_com_o_nome_original(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0005")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE mix_presets SET name = 'Karaokê' WHERE name = 'Sem voz'"))
        command.upgrade(config, "0006")
        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT name, icon, color FROM mix_presets ORDER BY position")
            ).all()
    finally:
        engine.dispose()

    assert [tuple(r) for r in rows] == [
        ("Original", "graphic_eq", None),
        ("Karaokê", None, None),
        ("Sem bateria", "volume_off", "drums"),
        ("Sem baixo", "volume_off", "bass"),
        ("Só voz", "mic", "vocals"),
    ]
    command.downgrade(config, "0005")
    command.upgrade(config, "head")


def test_0007_capa_led_sobe_e_desce_sem_perder_as_sessoes(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0006")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO sessions (id, code, source_url, artist, title, artist_key,"
                    " search_key, state, progress, created_at, updated_at) VALUES ("
                    "'00000000000000000000000000000001', 'ST-001', 'https://youtu.be/a',"
                    " 'Yes', 'Roundabout', 'yes', 'yes roundabout', 'ready', 100,"
                    " '2026-11-30 00:00:00', '2026-11-30 00:00:00')"
                )
            )
        command.upgrade(config, "head")
        with engine.connect() as conn:
            # Sessões antigas ficam sem capa (migration não usa rede).
            assert conn.execute(text("SELECT code, cover FROM sessions")).all() == [
                ("ST-001", None)
            ]
        command.downgrade(config, "0006")
        with engine.connect() as conn:
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(sessions)"))}
            assert "cover" not in columns
            assert conn.execute(text("SELECT count(*) FROM sessions")).scalar() == 1
    finally:
        engine.dispose()
    command.upgrade(config, "head")


def test_0008_converte_o_loop_salvo_em_trecho(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0007")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            for n in (1, 2, 3):
                conn.execute(
                    text(
                        "INSERT INTO sessions (id, code, source_url, artist, title, artist_key,"
                        " search_key, state, progress, created_at, updated_at) VALUES ("
                        f"'0000000000000000000000000000000{n}', 'ST-00{n}', 'https://youtu.be/a',"
                        " 'Yes', 'Roundabout', 'yes', 'yes roundabout', 'ready', 100,"
                        " '2026-11-30 00:00:00', '2026-11-30 00:00:00')"
                    )
                )
            # A primeira tem loop; a segunda tem mix sem loop; a terceira, um loop curto demais.
            conn.execute(
                text(
                    "INSERT INTO mix_states (session_id, stems, loop_a_s, loop_b_s, updated_at)"
                    " VALUES ('00000000000000000000000000000001', '{}', 12.5, 30,"
                    " '2026-11-30 00:00:00'), ('00000000000000000000000000000002', '{}', NULL,"
                    " NULL, '2026-11-30 00:00:00'), ('00000000000000000000000000000003', '{}',"
                    " 10.0, 10.3, '2026-11-30 00:00:00')"
                )
            )
        command.upgrade(config, "head")
        with engine.connect() as conn:
            # O loop curto ganha o mínimo de 0,5 s (#108).
            assert conn.execute(
                text(
                    "SELECT session_id, name, start_s, end_s FROM session_sections"
                    " ORDER BY session_id"
                )
            ).all() == [
                ("00000000000000000000000000000001", "Loop salvo", 12.5, 30),
                ("00000000000000000000000000000003", "Loop salvo", 10.0, 10.5),
            ]
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(mix_states)"))}
            assert {"loop_a_s", "loop_b_s"}.isdisjoint(columns)
            assert conn.execute(text("SELECT count(*) FROM mix_states")).scalar() == 3
        command.downgrade(config, "0007")
        with engine.connect() as conn:
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(mix_states)"))}
            assert {"loop_a_s", "loop_b_s"} <= columns
            tables = {row[0] for row in conn.execute(text("SELECT name FROM sqlite_master"))}
            assert "session_sections" not in tables
            assert conn.execute(text("SELECT count(*) FROM mix_states")).scalar() == 3
    finally:
        engine.dispose()


def _presets_0008(conn: object, rows: list[tuple[str, str, int, bool, dict[str, object]]]) -> None:
    import json

    from sqlalchemy.engine import Connection

    assert isinstance(conn, Connection)
    conn.execute(text("DELETE FROM mix_presets"))
    for preset_id, name, position, visible, stems in rows:
        conn.execute(
            text(
                "INSERT INTO mix_presets (id, name, position, visible, stems, icon, color)"
                " VALUES (:id, :name, :position, :visible, :stems, 'star', 'red')"
            ),
            {
                "id": preset_id,
                "name": name,
                "position": position,
                "visible": visible,
                "stems": json.dumps(stems),
            },
        )


def _level(volume: int = 100, mute: bool = False, pan: float = 0) -> dict[str, object]:
    return {"volume": volume, "pan": pan, "mute": mute}


def _all(**over: dict[str, object]) -> dict[str, object]:
    return {s: over.get(s, _level()) for s in ("vocals", "drums", "bass", "other")}


def test_0009_acha_o_original_renomeado_e_poe_os_visiveis_na_mixagem(settings: Settings) -> None:
    import json

    from alembic import command

    from tests.conftest import alembic_config

    longo = "Estudo lento do refrão com a voz baixa"  # 38 letras: fica intacto
    config = alembic_config(settings.database_url)
    command.upgrade(config, "0008")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            _presets_0008(
                conn,
                [
                    (
                        "00000000000000000000000000000001",
                        "Sem voz",
                        0,
                        True,
                        _all(vocals=_level(mute=True)),
                    ),
                    (
                        "00000000000000000000000000000002",
                        "Escondido",
                        1,
                        False,
                        _all(bass=_level(60)),
                    ),
                    ("00000000000000000000000000000003", "Tudo", 2, True, _all()),
                    (
                        "00000000000000000000000000000004",
                        longo,
                        3,
                        True,
                        _all(drums=_level(30, pan=-0.5)),
                    ),
                    (
                        "00000000000000000000000000000005",
                        "Só baixo",
                        4,
                        True,
                        _all(vocals=_level(mute=True)),
                    ),
                ],
            )
        command.upgrade(config, "0009")
        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT name, mixing_slot, stems FROM mix_presets ORDER BY position")
            ).all()
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(mix_presets)"))}
        # O neutro (renomeado "Tudo") é o Original; os 2 primeiros visíveis vão para a Mixagem.
        assert [(r[0], r[1]) for r in rows] == [
            ("Sem voz", 1),
            ("Escondido", None),
            ("Tudo", 0),
            (longo, 2),
            ("Só baixo", None),
        ]
        stems = [json.loads(r[2]) if isinstance(r[2], str) else r[2] for r in rows]
        assert all(s[stem]["solo"] is False for s in stems for stem in s)
        assert stems[3]["drums"] == {"volume": 30, "pan": -0.5, "mute": False, "solo": False}
        assert {"visible", "icon", "color"}.isdisjoint(columns)

        command.downgrade(config, "0008")
        with engine.connect() as conn:
            back = conn.execute(
                text("SELECT name, visible, icon, stems FROM mix_presets ORDER BY position")
            ).all()
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(mix_presets)"))}
        assert "mixing_slot" not in columns
        assert [r[0] for r in back] == ["Sem voz", "Escondido", "Tudo", longo, "Só baixo"]
        # Só os que estavam na Mixagem voltam a "Mostrar no seletor".
        assert [bool(r[1]) for r in back] == [True, False, True, True, False]
        assert [r[2] for r in back] == ["mic_off", None, None, None, None]
        back_stems = json.loads(back[3][3]) if isinstance(back[3][3], str) else back[3][3]
        assert back_stems["drums"] == {"volume": 30, "pan": -0.5, "mute": False}
        command.upgrade(config, "head")
    finally:
        engine.dispose()


def test_0009_cria_o_original_quando_nao_ha_neutro(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0008")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            # O "Original" foi editado (não é mais neutro): o nome fica com ele.
            _presets_0008(
                conn,
                [
                    (
                        "00000000000000000000000000000001",
                        "Original",
                        0,
                        True,
                        _all(bass=_level(80)),
                    ),
                    (
                        "00000000000000000000000000000002",
                        "Sem voz",
                        1,
                        False,
                        _all(vocals=_level(mute=True)),
                    ),
                ],
            )
        command.upgrade(config, "head")
        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT name, position, mixing_slot FROM mix_presets ORDER BY position")
            ).all()
    finally:
        engine.dispose()

    assert [tuple(r) for r in rows] == [
        ("Original", 0, 1),
        ("Sem voz", 1, None),
        ("Original (100%)", 2, 0),
    ]


def test_0009_nome_reserva_do_original_nao_colide(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0008")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            _presets_0008(
                conn,
                [
                    (
                        "00000000000000000000000000000001",
                        "Original",
                        0,
                        True,
                        _all(bass=_level(80)),
                    ),
                    (
                        "00000000000000000000000000000002",
                        "Original (100%)",
                        1,
                        True,
                        _all(vocals=_level(mute=True)),
                    ),
                ],
            )
        command.upgrade(config, "head")
        with engine.connect() as conn:
            original = conn.execute(
                text("SELECT name FROM mix_presets WHERE mixing_slot = 0")
            ).scalar_one()
    finally:
        engine.dispose()

    assert original == "Original (100%) 2"


def test_0009_sem_preset_nenhum_cria_o_original(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0008")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            _presets_0008(conn, [])
        command.upgrade(config, "head")
        with engine.connect() as conn:
            rows = conn.execute(text("SELECT name, mixing_slot FROM mix_presets")).all()
    finally:
        engine.dispose()

    assert [tuple(r) for r in rows] == [("Original", 0)]


def test_0010_capa_que_ja_existia_vem_da_thumb(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0009")
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            for n, cover in ((1, "'AAAA'"), (2, "NULL")):
                conn.execute(
                    text(
                        "INSERT INTO sessions (id, code, source_url, artist, title, artist_key,"
                        " search_key, state, progress, cover, created_at, updated_at) VALUES ("
                        f"'0000000000000000000000000000000{n}', 'ST-00{n}', 'https://youtu.be/a',"
                        f" 'Yes', 'Roundabout', 'yes', 'yes roundabout', 'ready', 100, {cover},"
                        " '2026-12-01 00:00:00', '2026-12-01 00:00:00')"
                    )
                )
        command.upgrade(config, "head")
        with engine.connect() as conn:
            rows = conn.execute(
                text(
                    "SELECT code, cover_source, cover_manual, cover_seed, cover_album"
                    " FROM sessions ORDER BY code"
                )
            ).all()
            assert rows == [("ST-001", "thumb", 0, None, None), ("ST-002", None, 0, None, None)]
        command.downgrade(config, "0009")
        with engine.connect() as conn:
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(sessions)"))}
            assert not {"cover_source", "cover_manual", "cover_seed", "cover_album"} & columns
    finally:
        engine.dispose()
    command.upgrade(config, "head")


def test_0011_jobs_antigos_ficam_com_zero_stems_gravados(settings: Settings) -> None:
    from alembic import command

    from tests.conftest import alembic_config

    config = alembic_config(settings.database_url)
    command.upgrade(config, "0010")
    sid = "00000000000000000000000000000001"
    engine = make_engine(settings.database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO sessions (id, code, source_url, artist, title, artist_key,"
                    " search_key, state, progress, created_at, updated_at) VALUES ("
                    f"'{sid}', 'ST-001', 'https://youtu.be/a', 'Yes', 'Roundabout', 'yes',"
                    " 'yes roundabout', 'ready', 100, '2026-12-01 00:00:00',"
                    " '2026-12-01 00:00:00')"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO jobs (id, kind, session_id, state, progress, attempt,"
                    " created_at, updated_at) VALUES ("
                    f"'00000000000000000000000000000002', 'process', '{sid}', 'done', 100, 1,"
                    " '2026-12-01 00:00:00', '2026-12-01 00:00:00')"
                )
            )
        command.upgrade(config, "head")
        with engine.connect() as conn:
            assert conn.execute(text("SELECT stems_done FROM jobs")).all() == [(0,)]
        command.downgrade(config, "0010")
        with engine.connect() as conn:
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(jobs)"))}
            assert "stems_done" not in columns
    finally:
        engine.dispose()
    command.upgrade(config, "head")
