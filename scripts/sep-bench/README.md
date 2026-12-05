# Comparação de separadores (issue #40)

Separa as mesmas músicas de várias formas e grava os 4 stems do Stemma (voz, bateria, baixo, outros) lado a lado, para comparar **de ouvido**. Roda num ambiente próprio, com um torch novo (CUDA 12.6): **não mexe no Stemma instalado** nem no serviço.

## Receitas

| Nº | Receita | Por que está aqui |
|---|---|---|
| 1 | `htdemucs` | O que o Stemma usa hoje: é a base da comparação |
| 2 | `htdemucs_ft` | O mesmo Demucs, com um modelo afinado para cada stem. Cerca de 4 vezes mais lento |
| 3 | BS-RoFormer SW | Um modelo só, de 6 stems (guitarra e piano voltam para "outros"). Candidato principal para a **bateria** |
| 4 | Voz Mel-RoFormer (Kim) + SW | Tira a voz primeiro, com o modelo de voz mais "limpo" (menos vazamento), e separa o resto com o SW |
| 5 | Voz Mel-RoFormer FV4 + SW | Igual à 4, mas com um modelo de voz "cheio": guarda mais reverb e respiração, com um pouco mais de vazamento |
| 6 | Voz Mel-RoFormer (Kim) + `htdemucs_ft` | A voz do RoFormer com a bateria e o baixo do Demucs afinado |

Os nomes dos modelos estão no topo do `bench.py`. Para testar outro, troque o nome lá. A lista completa sai com `uv run audio-separator --list_models`.

## Antes de rodar (no PC com a GPU)

- **Driver da NVIDIA** recente (528 ou mais novo; vale atualizar pelo GeForce Experience ou pelo site).
- **uv**, **ffmpeg** e **Deno ou Node** no `PATH`. São os mesmos que o Stemma já usa.
- **Espaço:** uns 3 GB para o ambiente (torch com CUDA) e uns 3 GB para os modelos, que são baixados na primeira vez para `modelos\`.
- Nenhuma música separando no Stemma ao mesmo tempo: a GPU tem só 4 GB.

## Rodar

```powershell
cd C:\git\stemma\scripts\sep-bench
uv run bench.py "https://www.youtube.com/watch?v=..." --trecho 0:40-1:40
```

- A primeira execução cria o ambiente e baixa os modelos, o que demora.
- `--trecho` separa só um pedaço. Recomendado: a música inteira, vezes 6 receitas, na GTX 1650, pode levar mais de uma hora.
- Dá para passar vários links ou arquivos de uma vez.
- `--receitas 1,3,4` escolhe só algumas receitas.
- Para testar dois trechos da mesma música, rode duas vezes com `--saida` diferentes. Exemplo em *Mama*: a parte da drum machine com voz, e o final, com a bateria de verdade.

O resultado fica assim:

```
saida\
  resultados.md                tempo, VRAM e perda na soma de cada receita
  <música>\
    original.wav               o trecho de partida (44,1 kHz)
    1-atual\voz.wav  bateria.wav  baixo.wav  outros.wav
    2-demucs-ft\...
    ...
```

Os WAVs são em ponto flutuante de 32 bits (abrem no Audacity, no VLC e no Reaper). Para comparar receitas, abra os stems no Audacity em faixas lado a lado e ouva cada um sozinho.

## O que ouvir

- **Bateria (o foco):**
  - na parte da drum machine, ela vai inteira para `bateria.wav`, ou um pedaço escapa para `outros.wav`? Ouça os dois;
  - o ataque do bumbo e da caixa soa firme ou "aguado";
  - no final, a bateria acústica continua boa.
- **Voz:**
  - nas entradas depois de um silêncio, a voz "liga" seca e de repente, ou entra com naturalidade?
  - o reverb da voz fica na voz, ou some e aparece em `outros`?
  - compare a 4 (mais limpa) com a 5 (mais cheia).
- **Vazamento:** em cada stem, quanto dos outros instrumentos ainda se ouve.
- **Perda na soma** (no `resultados.md`): quanto do original falta quando se somam os 4 stems. No Stemma, a soma é o preset "Original". Quanto mais negativo, melhor: de −30 dB para baixo ninguém percebe; perto de −10 dB a soma já soa diferente do original.

Anote a receita de que mais gostou para cada stem e os tempos. É o que vai para a ADR da #40.
