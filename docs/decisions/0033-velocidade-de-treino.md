# 0033 — Velocidade de treino: `playbackRate` com tom preservado e BPM medido uma vez

- **Status:** aceita (2026-12-11) — #212, parte do épico #211 (Treino)

## Contexto
O modo Treino toca a música de 50% a 150% da velocidade sem mudar o tom, mostrada em BPM ("110% · original 120"). Os 4 stems seguem em sincronia, no celular e no PC. O motor de áudio já toca cada stem num `<audio>` em streaming ([ADR 0006](0006-audio-no-celular.md), [0012](0012-audio-engine.md)).

## Decisão
**Esticar no tempo:** `HTMLMediaElement.playbackRate` com `preservesPitch = true` (com prefixos `webkit`/`moz`), nos mesmos 4 elementos.
- O `AudioEngine` guarda a velocidade base (`_speed`); a correção de deriva passa a ser `velocidade × (1 ± 2%)`; o `MasterClock` ganha uma taxa e reancora ao mudá-la (a posição é `âncora + Δt · taxa`). Os quatro pontos que assumiam 1× (alinhar, pausar, e as duas ramificações do resync) usam a taxa. O loop A–B e o seek continuam em segundos de música, então não dependem da velocidade.
- A faixa é 50–150%; a música sempre abre em 100%. A velocidade não é persistida na sessão.

**Alternativas descartadas**
- *Stretcher em worklet sobre PCM decodificado* (phase vocoder/WSOLA): mantém os stems travados em fase, mas exige decodificar tudo na memória, o que o [ADR 0006](0006-audio-no-celular.md) evitou no celular, e custa CPU a 60 fps do áudio. (Revisto em [0035](0035-esticador-signalsmith.md): o Signalsmith em modo ao vivo, sobre o streaming, sem decodificar nada.)
- *Pré-renderizar no servidor* (ffmpeg `atempo`/rubberband): um arquivo por velocidade, troca lenta e sem ajuste contínuo.

**Custo aceito:** cada stem é esticado de forma independente pelo navegador, então os stems não ficam travados em fase entre si; o sincronismo de relógio é o mesmo de antes (deriva corrigida), mas o timbre de ataques somados (bumbo + caixa + chimbal) pode "pentear" um pouco, mais perto de 50% e 150%. Vai para o teste de ouvido do dono.

**BPM:** medido uma vez e guardado na sessão (`sessions.bpm`, `sessions.bpm_status`, migration 0017).
- Detector em `pipeline/tempo.py`, só numpy (importado sob demanda; o CI não tem o grupo pipeline): PCM mono de 11 025 Hz do **stem de bateria** (ffmpeg), fluxo espectral (FFT 1024, hop 128) sem tendência, autocorrelação por FFT, pontuação em pente nos múltiplos 1–4, prior log-normal em 100 BPM (σ = 1 oitava), dobra de meio período quando ≤ 150 BPM, refino parabólico.
- Confiança = força do pico + estabilidade (5 trechos concordando em ±3%): `high`, `medium` ("~BPM", aviso de ritmo instável), `none` ("Não consegui medir"), `manual` (informado à mão; reprocessar **nunca** sobrescreve). `bpm_status` nulo = nunca analisado; músicas antigas são medidas ao abrir o painel (`POST /api/sessions/{id}/tempo/measure`); `PUT /api/sessions/{id}/tempo` grava o manual (30–300).
- Se o ffmpeg ou o numpy falham, a sessão fica "não medida" em vez de falhar o processamento.
- O BPM de referência é `round(bpm)`; toda a conversão % ↔ BPM parte dele (passo de 1 BPM com BPM, de 5% sem).

## Consequências
- Sem BPM a barra funciona em %; com BPM mostra BPM e a linha "110% · original 120".
- Limite conhecido: ambiguidade de oitava (170 → 85, 70 → 140). É o motivo do "Corrigir" manual.
- Os ganchos para "subir aos poucos" (#213), clique (#214) e a versão PC completa (#215) ficam fora deste ADR.

## Subir aos poucos (#213)
- **Dono da rampa: o `AudioEngine`** (`setRamp`, evento `ramp`; a conta é pura em `audio/ramp.ts`). Ele já enxerga a volta do loop (`tick`), então o passo acontece **logo depois do `seek` ao A**: o relógio mestre reancora na posição nova já com a taxa nova, sem salto nem dessincronia. A rampa sobrevive ao painel fechado e morre com o engine (trocar de música volta ao original).
- **Só vale com loop.** `setLoop(null)` desliga a rampa e mantém a velocidade de agora; o evento `loop` deixa o painel habilitar/desabilitar a opção. Trocar de trecho passa por `setLoop(null)` e, portanto, também desliga a rampa.
- **Conta em BPM** (ou em %, sem BPM): a cada volta, `min(alvo, BPM de agora + passo)`. Parte do que está tocando, então ajustar a velocidade à mão no meio da rampa vale na volta seguinte; no alvo (ou acima dele) fica onde está. Corrigir o BPM da música com a rampa ligada a desliga (a régua mudou).
- *(Superado pela #249, no fim deste ADR: a rampa termina no original.)* Padrão do protótipo: 100 → 135 BPM, +5 por volta (70 → 110%, sem BPM), encaixado em 50–150% do original da música. O botão Treino mostra a velocidade de agora com "↑" ("132 BPM ↑").

## Rampa até o original (#249)
- **A rampa vai da velocidade escolhida até o original e nunca passa dele.** O fim configurável (e o "100 → 135 BPM" do padrão acima) saiu: o alvo é sempre 100% da música; só se escolhem o **passo** (2, 5 ou 10 por volta, em BPM ou %) e o ponto de partida, que é a velocidade de agora. Acima de 100% não há rampa: a opção fica desligada.
- **No alvo, a rampa se desliga sozinha** (`climb()` do engine), com a música no original; antes ela só parava de subir e ficava "ligada".
- **Toda mudança de velocidade do usuário** (teclas 60–100%, − e +, `[`/`]`, `0`) passa por `setUserSpeed`, que reancora a rampa na velocidade nova (`rebaseRamp`) e a desliga em 100% ou mais. Assim a rampa nunca briga com o ajuste manual.
- **Segurar** `−`/`+` e `[`/`]`: com BPM, 1 por vez e, passada 1,5 s, 5 por vez; sem BPM, 5% por vez. Partindo de abaixo do original, **para no 100%** (soltar e segurar de novo é o que passa); `[`/`]` no teclado repetem 1 por vez, sem acelerar, e também param no 100%.
- **Sem BPM** tudo funciona em % (teclas 60–100%, passo da rampa em %).
