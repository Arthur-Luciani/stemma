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
- No PC o volume e o mudo ficam na faixa Clique do mixer (#215, abaixo).
- Constantes para afinar de ouvido: `CLICK_OFFSET_S`, `COUNT_IN_AUDIO_LEAD_S`, `ONSET_LEAD_S`.

## Versão PC (#215)

- **Janelinha do Treino** (a mesma `TrainingPanel` do celular): 720 px de largura, em duas colunas quando cabe, ancorada no botão Treino, com `Fechar [V]` e `Clique [C]` e a dica "As teclas [ e ] andam 1 BPM por vez" (protótipo "Bateria · Impresso", PC). Desvio do protótipo: lá a coluna 1 leva ritmo, velocidade e subir aos poucos, e a 2, o clique; aqui a coluna 1 leva ritmo e velocidade, e a 2, subir aos poucos e clique (a tela tem ~40 px a mais de cabeçalho, e com a rampa aberta a coluna 1 do protótipo rolaria por dentro). Os ~390 px de altura ficam bem acima do rodapé de atalhos; além disso a altura máxima vem do rodapé (`limit` do `TrainingPopover`, medida ao abrir e ao redimensionar): ela termina pelo menos 16 px acima dele (no protótipo, ~17 px); abaixo de 600 px de largura útil volta a uma coluna e rola por dentro. A linha do clique diz "volume na faixa Clique". O quadro "Atalhos sugeridos" do protótipo é anotação de design e não entrou: os atalhos estão no rodapé.
- **Faixa Clique no mixer do PC**: só com o clique ligado e batidas medidas. Uma linha de 62 px: chip, nome, volume e M na caixa à esquerda (sem pan, solo nem valor em texto) e, à direita, um painel escuro com um traço por compasso (decorativo, espaçado pelo BPM; mais fraco com volume baixo ou mudo). O cursor a atravessa, como nas stems. É o mesmo `ClickMix` do mix e dos presets da #214. Para as 4 stems continuarem sem rolagem, com a faixa o mixer usa o modo compacto também entre 851 e 960 px de altura (cópia das regras de `max-height: 850px`, prefixadas por `[data-click]`). Medido sem rolagem em 1366×768, 1280×768, 1366×860, 1440×900 e 1366×940–1000; abaixo de 768 de altura a página rola ~20 px com o clique ligado.
- **Atalhos** (`mixer/shortcuts.ts`): `V` abre/fecha o Treino, `C` liga/desliga o clique (só com batidas), `[` e `]` andam 1 BPM (5% sem BPM) e `0` volta ao original (já existia). `[` e `]` casam por `event.key`, não por `code`: no ABNT2 o `code` dessas teclas é trocado. Com o foco dentro da janelinha (um `role="dialog"`, que os atalhos ignoram), só as teclas do Treino passam (`data-training-shortcuts`); em campo de texto (o BPM) nada dispara. Os atalhos entram no rodapé: "V treino", "C clique", "[ ] velocidade".

## Ajuste manual do Tempo 1 (#228)

- **Por quê.** A detecção acha bem as batidas, mas o 1º tempo do compasso vem de uma heurística global de energia (bumbo/caixa em 4/4) e em várias músicas cai na batida errada.
- **Dado.** `sessions.downbeat_offset`, inteiro 0–3, padrão 0, `NOT NULL` com `server_default 0` (migration 0019). É **separado** das batidas medidas: `beats.phase` continua como a análise achou, e o acento cai na batida `i` quando `(i − phase − offset) mod 4 = 0` (`isDownbeat`, tratando negativos). Vai em `SessionOut.downbeat_offset`; `GET /beats` não muda. Gravação: `PUT /api/sessions/{id}/downbeat` com `{"offset": 0–3}` (422 fora disso; 404 `beats_not_found` sem batidas), que devolve a música.
- **Recalcular o BPM** (`PUT /tempo`, ou qualquer análise que refaça as batidas) **zera** o ajuste. As batidas novas têm outra grade e outra fase (170 → 85 muda quais batidas existem), então um deslocamento escolhido sobre as de antes não vale mais; zerar é previsível e o usuário reajusta em dois toques. Se a re-medição falha e as batidas ficam "nunca analisadas", o ajuste também volta a 0.
- **Clique.** `BeatGrid.offset` (opcional, 0 = como detectado). `AudioEngine.setBeats` já reagenda a janela à frente quando está tocando, então a troca de acento se ouve na hora, sem pausar nem reiniciar. O hook `useClickBeats` passa o ajuste da música ao engine.
- **UI** (celular e PC, a mesma `ClickSection`): com o clique ligado, a linha **Tempo 1** — `‹` e `›` andam o acento uma batida (circular em 0–3) e **Aqui** marca a batida mais próxima da posição atual (`downbeatOffsetAt`, empate para a anterior) como o 1º tempo. Os três têm 44 px de alvo. A gravação é otimista (o cache da música muda antes da resposta; se falhar, aparece o erro e a música é relida). Desvio do protótipo (quadro 6, "Bateria · Impresso"): lá os botões deslocam o instante de início em ±0,05 s e o apoio diz "começa em 4,30 s"; aqui, como definido na issue, andam **±1 batida** e o apoio diz "Como detectado" ou "N batida(s) depois do detectado". O visual (linha, botões vazados com borda de 3 px, "Aqui" cheio) segue o protótipo.
- **"Aqui" na posição do relógio**, não na do que se ouve: com o esticador o áudio sai alguns ms depois, bem menos que a distância entre duas batidas, então a batida mais próxima é a mesma.
