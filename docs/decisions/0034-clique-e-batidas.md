# 0034 — Clique que acompanha as batidas reais, guardadas com a música

- **Status:** aceita (2026-12-11) — #214, parte do épico #211 (Treino)

## Contexto
O Treino ganha um clique (metrônomo) que toca junto da música. Um metrônomo de BPM fixo sai do tempo em músicas com andamento que varia ou que não começam na batida; por isso o clique segue as **batidas reais** da gravação e acompanha a velocidade de [0033](0033-velocidade-de-treino.md).

## Decisão
**Batidas.** Detectadas uma vez e guardadas com a sessão (`sessions.beats`, JSON, carga adiada; `sessions.has_beats`, tri-estado: nulo = nunca analisada, falso = não achou, verdadeiro = achou; migration 0018). Servidas por `GET /api/sessions/{id}/beats`, fora do `SessionOut`. `pipeline/beats.py`, só numpy: programação dinâmica no estilo Ellis sobre o envelope de onsets do stem de bateria, usando só a faixa de bumbo + caixa (o chimbal fica de fora: sem isso o rastreador trava nas contratempos), com o BPM do [0033](0033-velocidade-de-treino.md) como alvo. O avanço do onset (+29 ms) foi calibrado em fixtures sintéticas; o 1º tempo do compasso é a fase de maior onset médio (4/4). Informar o BPM à mão (`PUT /tempo`) refaz as batidas para esse BPM.

**Clique.** O `AudioEngine` agenda cliques no relógio do `AudioContext` com antecedência de 0,5 s: `quando = agora + (batida − posição) / velocidade`. Zera ao buscar, pausar, trocar a velocidade, travar, reancorar o relógio e voltar o loop; é limitado ao fim do loop. Tempo 1 é acentuado. A contagem de 1 compasso são 4 cliques no período local da batida, depois a música começa. O clique **não é um stem**: ignora solo e mudo dos stems.

**Mixagem.** `click: {volume 0–100 (70), mute}` opcional no estado e nos presets (apps e presets antigos sem o campo seguem valendo; a comparação de preset só considera o clique quando ele está ligado). No celular, uma faixa fina de 46 px no visor ocupa o lugar da linha "Em loop" (o loop continua aceso na onda e se desliga em Trechos). Para caber sem encolher as faixas dos stems, com o clique ligado a Mixagem usa o jogo compacto (teclas de 48, transporte de 56, onda de 6 linhas — 5 abaixo de 780 px —, vãos menores). Medido: sem rolagem em 360×740, 390×844 e 412×915; faixas dos stems em 82/92 px; alvos de toque ≥ 44 px.

**Alternativas descartadas.** Metrônomo de BPM fixo (sai do tempo). Clique como 5º stem (entraria em solo/mudo, no `Stem` do domínio e na exportação).

## Consequências
- Sem batidas ("não consegui medir"), o clique fica indisponível, com a explicação.
- A contagem usa um `setTimeout` para iniciar a música; no iOS Safari um `play()` atrasado pode ser bloqueado (Chrome/Android funcionam).
- No PC o interruptor existe no painel, mas o volume só aparece na faixa do celular até a #215.
- Constantes para afinar de ouvido: `CLICK_OFFSET_S`, `COUNT_IN_AUDIO_LEAD_S`, `ONSET_LEAD_S`.
