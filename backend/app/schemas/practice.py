import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Discriminator,
    Field,
    Tag,
    TypeAdapter,
    model_validator,
)

from app.domain.practice.analysis import AttemptResult
from app.domain.practice.clock_sync import ClockSyncReport
from app.domain.practice.constants import (
    MAX_BARS,
    MAX_BPM,
    MAX_CLOCK_READINGS,
    MAX_HITS,
    MAX_SOUNDS,
    MIN_BPM,
    AudioOutput,
    PortId,
    SoundOutput,
    Zone,
)
from app.domain.practice.drums.profile import SoundKind
from app.domain.practice.history import HistoryTrends
from app.domain.rudiments import RUDIMENTS, RudimentFamily


class GraceOut(BaseModel):
    """Notas de enfeite logo antes da principal: `n` 1 = flam, 2 = drag."""

    hand: Literal["R", "L"]
    n: int


class RudimentNoteOut(BaseModel):
    """Uma nota principal do ciclo. A pausa é a posição da grade sem nota."""

    pos: int
    hand: Literal["R", "L"]
    accent: bool = False
    grace: GraceOut | None = None
    buzz: bool = False


class CleanMark(BaseModel):
    """A primeira tentativa limpa: é dela que a evolução conta ("+16 BPM desde 10/11")."""

    bpm: int
    at: datetime


class LastAttempt(BaseModel):
    id: uuid.UUID
    at: datetime
    bpm: int
    clean: bool


class RudimentProgressOut(BaseModel):
    """O treino de um rudimento, calculado na hora a partir das tentativas guardadas."""

    attempts: int = 0
    # O maior BPM entre as tentativas limpas.
    clean_bpm: int | None = None
    first_clean: CleanMark | None = None
    last_attempt: LastAttempt | None = None


class RudimentOut(BaseModel):
    n: int
    name: str
    family: RudimentFamily
    grid: int
    beats: int
    notes: list[RudimentNoteOut]
    progress: RudimentProgressOut


class RudimentListOut(BaseModel):
    items: list[RudimentOut]


class PracticePlanCreate(BaseModel):
    """O pedido da sequência de uma tentativa (ADR 0040, "A sequência é montada no PC")."""

    model_config = ConfigDict(extra="forbid")

    rudiment: Annotated[int, Field(ge=1, le=len(RUDIMENTS))]
    bpm: Annotated[int, Field(ge=MIN_BPM, le=MAX_BPM)]
    # Em compassos: a duração em minutos já chega convertida.
    bars: Annotated[int, Field(ge=1, le=MAX_BARS)]
    output: SoundOutput
    # O perfil da bateria que vai tocar; só com `drum_midi`.
    profile: Annotated[str, Field(max_length=32)] | None = None

    @model_validator(mode="after")
    def _profile_goes_with_drum(self) -> "PracticePlanCreate":
        if (self.output == "drum_midi") != (self.profile is not None):
            raise ValueError("profile é obrigatório com drum_midi e não existe com speaker")
        return self


class PlannedSoundOut(BaseModel):
    """Um som da sequência. A tentativa cita cada um pela posição na lista."""

    # ms desde o primeiro tempo; negativo na contagem e no enfeite da primeira nota.
    t_ms: float
    # Com o clique desligado, o celular pula os `click`; a lista não muda.
    kind: SoundKind
    # O tempo 1 no clique, o acento no rudimento.
    strong: bool
    # Do compasso da contagem: não conta nota nem vai para a análise.
    count_in: bool
    # Os bytes prontos para a bateria, em hexadecimal ("99 39 7F"); ausente no alto-falante.
    midi: str | None = None


class PlannedNoteOut(BaseModel):
    """Uma nota principal esperada."""

    k: int
    t_ms: float
    hand: Literal["R", "L"]
    accent: bool


class PracticePlanOut(BaseModel):
    """A sequência inteira da tentativa, para tocar sem depender da rede."""

    plan_id: uuid.UUID
    bpm: int
    # ms de uma casa da grade.
    slot_ms: float
    sounds: list[PlannedSoundOut]
    notes: list[PlannedNoteOut]


class HitIn(BaseModel):
    """Uma batida bruta (ADR 0039): o instante e o que a porta mede. Sem medida, fica ausente."""

    model_config = ConfigDict(extra="forbid")

    # ms no relógio do `AudioContext` da tentativa, já sem a latência da calibração.
    t: Annotated[float, Field(allow_inf_nan=False)]
    force: Annotated[float, Field(ge=0, le=1)] | None = None
    piece: Annotated[str, Field(max_length=32)] | None = None
    zone: Zone | None = None


class PracticeAttemptCreate(BaseModel):
    """A tentativa com as batidas já convertidas no celular (ADR 0039, "O que vai para o PC ao
    fim"). É o formato que o app manda até o som e as batidas mudarem (#332, #333)."""

    model_config = ConfigDict(extra="forbid")

    rudiment: Annotated[int, Field(ge=1, le=len(RUDIMENTS))]
    bpm: Annotated[int, Field(ge=MIN_BPM, le=MAX_BPM)]
    input: PortId
    bars_requested: Annotated[int, Field(ge=1, le=MAX_BARS)]
    bars_played: Annotated[int, Field(ge=1, le=MAX_BARS)]
    played_ms: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    # Instante do primeiro tempo depois da contagem, no mesmo relógio das batidas.
    t0_ms: Annotated[float, Field(allow_inf_nan=False)]
    latency_ms: Annotated[float, Field(allow_inf_nan=False)] | None = None
    # Por onde o som saiu. Só é guardado: não muda o resultado.
    audio_output: AudioOutput = "speaker"
    hits: Annotated[list[HitIn], Field(max_length=MAX_HITS)]

    @model_validator(mode="after")
    def _played_within_requested(self) -> "PracticeAttemptCreate":
        if self.bars_played > self.bars_requested:
            raise ValueError("bars_played maior que bars_requested")
        return self


# ---------------------------------------------------------------- o bruto (ADR 0040, #328)

# Um instante em ms ou s; o relógio está no nome do campo: `perf` é `performance.now()`, `ctx` é o
# `AudioContext`.
_Instant = Annotated[float, Field(allow_inf_nan=False)]
_Delay = Annotated[float, Field(ge=0, allow_inf_nan=False)]


# Uma mensagem MIDI inteira em hexadecimal ("99 26 69").
_MidiHex = Annotated[str, Field(max_length=1024, pattern=r"^[0-9A-Fa-f]{2}( [0-9A-Fa-f]{2})*$")]


class SentSoundIn(BaseModel):
    """Um som mandado para a bateria."""

    model_config = ConfigDict(extra="forbid")

    # A posição em `sounds`, no plano. Um clique pulado não aparece.
    i: Annotated[int, Field(ge=0)]
    planned_ms: _Instant
    # Início e fim da escrita pelo Bluetooth; sem fim, a escrita falhou ou não acabou.
    called_ms: _Instant
    done_ms: _Instant | None = None


class MidiHitIn(BaseModel):
    """Uma mensagem MIDI como chegou, batida ou não: quem sabe é o perfil da bateria."""

    model_config = ConfigDict(extra="forbid")

    perf_ms: _Instant
    midi: _MidiHex
    # O carimbo do pacote BLE, no relógio da bateria.
    packet_ms: Annotated[int, Field(ge=0)] | None = None


class ContextInstantIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ctx_s: _Instant


class ClockReadingIn(BaseModel):
    """Os dois relógios do celular lidos juntos."""

    model_config = ConfigDict(extra="forbid")

    perf_ms: _Instant
    # O `currentTime` do contexto na mesma hora.
    ctx_s: _Instant
    # O `getOutputTimestamp`; ausente quando o navegador não tem.
    out_ctx_s: _Instant | None = None
    out_perf_ms: _Instant | None = None
    output_latency_s: _Delay = 0.0
    base_latency_s: _Delay = 0.0


class PlayedSoundIn(BaseModel):
    """Um som agendado no alto-falante."""

    model_config = ConfigDict(extra="forbid")

    i: Annotated[int, Field(ge=0)]
    scheduled_ctx_s: _Instant


class MicHitIn(BaseModel):
    """Uma batida que o detector do microfone achou."""

    model_config = ConfigDict(extra="forbid")

    # O instante gravado, ainda com o atraso do alto-falante ao microfone.
    ctx_s: _Instant
    level_db: _Instant
    # O atraso medido nos cliques desta tentativa; ausente sem clique para medir, e aí vale a
    # constante da calibração.
    mic_delay_ms: _Delay | None = None


class _RawAttempt(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # A sequência tocada: o rudimento, o andamento e a duração saem dela.
    plan_id: uuid.UUID
    # Sem calibração, nada é somado às batidas.
    calibration_id: uuid.UUID | None = None
    # ms tocados desde o primeiro tempo, até o fim ou até parar antes.
    played_ms: Annotated[float, Field(ge=0, allow_inf_nan=False)]


class DrumAttemptCreate(_RawAttempt):
    """O bruto pela bateria: envio e chegada em `performance.now()`."""

    input: Literal["midi"]
    output: Literal["drum_midi"]
    profile: Annotated[str, Field(max_length=32)]
    # O primeiro tempo depois da contagem.
    t0_perf_ms: _Instant
    sent: Annotated[list[SentSoundIn], Field(max_length=MAX_SOUNDS)]
    hits: Annotated[list[MidiHitIn], Field(max_length=MAX_HITS)]


class SpeakerAttemptCreate(_RawAttempt):
    """O bruto pelo alto-falante, com o pad e o microfone: tudo no relógio do `AudioContext`."""

    input: Literal["microphone"]
    output: Literal["speaker"]
    # O primeiro tempo depois da contagem.
    t0: ContextInstantIn
    clock: Annotated[list[ClockReadingIn], Field(max_length=MAX_CLOCK_READINGS)]
    played: Annotated[list[PlayedSoundIn], Field(max_length=MAX_SOUNDS)]
    # O volume de um toque normal, da calibração do microfone neste celular: a régua da força. Sem
    # ele, a força não é medida.
    tap_db: _Instant | None = None
    hits: Annotated[list[MicHitIn], Field(max_length=MAX_HITS)]


RawAttemptCreate = DrumAttemptCreate | SpeakerAttemptCreate

# Para reler o bruto guardado.
RAW_ATTEMPT: TypeAdapter[RawAttemptCreate] = TypeAdapter(
    Annotated[RawAttemptCreate, Field(discriminator="output")]
)


def _attempt_format(body: Any) -> str | None:
    """Só o bruto tem `output`; o formato de antes não tem."""
    output = body.get("output", "converted") if isinstance(body, dict) else None
    return output if isinstance(output, str) else None


# O corpo do `POST /api/practice/attempts`: o formato de antes ou um dos dois brutos.
AttemptBody = Annotated[
    Annotated[PracticeAttemptCreate, Tag("converted")]
    | Annotated[DrumAttemptCreate, Tag("drum_midi")]
    | Annotated[SpeakerAttemptCreate, Tag("speaker")],
    Discriminator(_attempt_format),
]


# ---------------------------------------------------------------- a calibração (ADR 0040, #330)


class CalibrationPlanOut(BaseModel):
    """A rodada que o celular toca para calibrar."""

    # ms desde o primeiro clique. Só a guia, com os bytes prontos quando é a bateria que toca.
    sounds: list[PlannedSoundOut]
    # Quando a pessoa bate (no meio de cada dois cliques), para a tela marcar.
    taps: list[float]


class DrumCalibrationCreate(BaseModel):
    """O bruto da rodada pela bateria, como o da tentativa: envio e chegada em
    `performance.now()`."""

    model_config = ConfigDict(extra="forbid")

    output: Literal["drum_midi"]
    profile: Annotated[str, Field(max_length=32)]
    sent: Annotated[list[SentSoundIn], Field(min_length=2, max_length=MAX_SOUNDS)]
    hits: Annotated[list[MidiHitIn], Field(max_length=MAX_HITS)]


class SpeakerCalibrationCreate(BaseModel):
    """O bruto da rodada pelo alto-falante, com o microfone: tudo no relógio do `AudioContext`."""

    model_config = ConfigDict(extra="forbid")

    output: Literal["speaker"]
    played: Annotated[list[PlayedSoundIn], Field(min_length=2, max_length=MAX_SOUNDS)]
    # O `mic_delay_ms` só fica guardado: a constante sai das batidas, nas duas saídas.
    hits: Annotated[list[MicHitIn], Field(max_length=MAX_HITS)]


CalibrationCreate = DrumCalibrationCreate | SpeakerCalibrationCreate
CalibrationBody = Annotated[CalibrationCreate, Field(discriminator="output")]


class CalibrationOut(BaseModel):
    """A calibração guardada. Batidas de menos são recusadas com erro."""

    # O celular guarda e cita em cada tentativa (`calibration_id`).
    id: uuid.UUID
    # O que o PC soma às batidas: negativo quando elas chegam depois.
    constant_ms: float
    # Quanto o atraso variou de uma batida para outra (desvio padrão).
    spread_ms: float


# ---------------------------------------------------------------- o preparo da bateria (#331)


class DrumSetupIn(BaseModel):
    """O pedido do próximo passo do preparo. Sem `session`, começa um preparo novo."""

    model_config = ConfigDict(extra="forbid")

    # O nome do aparelho conectado: é por ele que o PC acha o perfil.
    device_name: Annotated[str, Field(max_length=128)]
    session: uuid.UUID | None = None
    # As mensagens SysEx que chegaram desde o passo anterior, inteiras e em ordem. Vazia quando
    # nenhuma chegou no prazo.
    replies: Annotated[list[_MidiHex], Field(max_length=64)] = []


class DrumSetupOut(BaseModel):
    """Um passo do preparo. O celular manda `send` na ordem, espera `await_replies` respostas SysEx
    por até `timeout_ms`, espera `wait_ms` e chama de novo com o que chegou, até `done`."""

    # Ausentes quando o PC não conhece a bateria: a pessoa ajusta o kit na mão.
    profile: str | None = None
    session: uuid.UUID | None = None
    # Mensagens MIDI prontas, em hexadecimal.
    send: list[str] = []
    await_replies: int = 0
    timeout_ms: int = 0
    wait_ms: int = 0
    # O que mandar ao sair da Prática para a bateria voltar ao kit de antes; vazio enquanto não há
    # o que desfazer. Vale sempre o do último passo recebido, com ou sem `done`.
    restore: list[str] = []
    done: bool


class PracticeAttemptOut(BaseModel):
    """Uma tentativa guardada, com o resultado completo da análise."""

    id: uuid.UUID
    rudiment: int
    bpm: int
    input: PortId
    bars_requested: int
    bars_played: int
    played_ms: float
    latency_ms: float | None
    created_at: datetime
    analysis_version: int
    clean: bool
    # O BPM limpo do rudimento antes desta tentativa, e se ela o superou ("BPM limpo novo").
    clean_bpm_before: int | None
    new_clean_bpm: bool
    result: AttemptResult
    # O que o ClockSync fez com o horário das batidas; `None` nas tentativas sem o bruto.
    clock_sync: ClockSyncReport | None = None


class PracticeAttemptItemOut(BaseModel):
    """Uma tentativa nas listas do histórico e do Seu treino (#297): o que as linhas e os gráficos
    mostram, sem o resultado inteiro (que abre na tela da tentativa)."""

    id: uuid.UUID
    rudiment: int
    bpm: int
    input: PortId
    created_at: datetime
    clean: bool
    # Subiu o BPM limpo do rudimento quando foi tocada.
    new_clean_bpm: bool
    played_ms: float
    pct_in_time: float
    # Firmeza (±ms) e a média de cada mão; `None` sem batida bastante.
    firmness_ms: float | None
    right_ms: float | None
    left_ms: float | None
    accents: int
    # `None` quando a porta não mediu a força.
    accents_strong: int | None
    strong_misplaced: int | None


class RudimentHistoryOut(BaseModel):
    """O cartão e as tendências do histórico de um rudimento."""

    attempts: int
    clean_attempts: int
    # Tempo tocando: a soma da duração tocada das tentativas.
    played_ms: float
    first_at: datetime
    clean_bpm: int | None
    first_clean: CleanMark | None
    trends: HistoryTrends


class PracticeAttemptListOut(BaseModel):
    """As tentativas, da mais nova à mais antiga. Com `rudiment`, vem também o histórico dele
    (`None` se ainda não foi tocado)."""

    items: list[PracticeAttemptItemOut]
    history: RudimentHistoryOut | None
