<p align="right"><a href="README.md">English</a> · <strong>Português</strong></p>

<p align="center">
  <img src="docs/assets/logo.svg" width="88" alt="">
</p>

<h1 align="center">stemma</h1>

<p align="center">
  <strong>Tire a voz. Isole o baixo. Toque junto.</strong><br>
  Separe qualquer música em voz, bateria, baixo e outros com IA, no seu próprio PC,<br>
  e mixe cada parte do celular ou do desktop.
</p>

<p align="center">
  <a href="https://github.com/Arthur-Luciani/stemma/releases/latest"><img src="https://img.shields.io/github/v/release/Arthur-Luciani/stemma?label=vers%C3%A3o&color=c18a3a" alt="Última versão"></a>
  <a href="https://github.com/Arthur-Luciani/stemma/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Arthur-Luciani/stemma/ci.yml?branch=main&label=CI" alt="CI"></a>
  <img src="https://img.shields.io/badge/Windows-GPU%20NVIDIA-3fb896" alt="Windows com GPU NVIDIA">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-6cb8f0" alt="Licença MIT"></a>
</p>

<p align="center">
  <a href="https://github.com/Arthur-Luciani/stemma/releases/latest"><strong>Baixar para Windows</strong></a>
  ·
  <a href="#como-funciona">Como funciona</a>
  ·
  <a href="#instalar">Instalar</a>
</p>

<p align="center">
  <img src="docs/assets/celular-biblioteca.png" width="245" alt="Biblioteca no celular: músicas com capas em LED, campo de busca, filtros de repertório, artista e estado, e ícones de sincronia na nuvem">
  &nbsp;
  <img src="docs/assets/celular-mixer.png" width="245" alt="Mixer no celular: capa em LED, tempo em destaque, forma de onda em blocos com loop aceso, presets de um toque, atalho do trecho e botão Treino">
  &nbsp;
  <img src="docs/assets/celular-ajustar.png" width="245" alt="Mixagem no celular: faders coloridos, pan, mute e solo para Voz, Bateria, Baixo e Outros">
</p>

## Para que serve

- 🎤 **Cantar por cima**: o preset **Sem voz** transforma qualquer música em karaokê.
- 🥁 **Tocar no lugar da banda**: tire a bateria, o baixo ou a guitarra — ou salve seus próprios presets — e assuma a parte.
- 🎧 **Tirar de ouvido**: deixe só o instrumento em **solo**, salve **trechos** nomeados em loop e reduza o **BPM** sem mudar o tom até sair.

## Como funciona

1. **Busque.** Digite o nome da música (com prévia de 30 segundos antes de escolher) ou cole um link do YouTube.
2. **Separe.** O modelo BS-RoFormer SW ([audio-separator](https://github.com/nomadkaraoke/python-audio-separator)) roda na sua GPU e divide a música em 4 stems. Uma música de 5 minutos fica pronta em cerca de 2 minutos[^tempo].
3. **Toque junto.** Abra o mixer no celular ou no PC, escolha um preset ou ajuste cada stem, marque um trecho ou ajuste o BPM e dê o play.

## Feito para usar no celular

O Stemma roda no seu PC e abre no celular como app (PWA), com HTTPS, pelo [Tailscale](https://tailscale.com/). Não precisa abrir porta no roteador nem expor nada na internet. Para abrir, aponte a câmera para o QR code do app ou do ícone na bandeja do Windows.

<p align="center">
  <img src="docs/assets/celular-adicionar.png" width="245" alt="Tela Adicionar no celular: busca no YouTube com prévia de 30 segundos e selos automáticos de áudio do álbum ou ao vivo">
  &nbsp;
  <img src="docs/assets/celular-trechos.png" width="245" alt="Tela Trechos no celular: trecho salvo em loop com mini forma de onda, marcação de começo e fim e ajuste de 0,1 segundo">
  &nbsp;
  <img src="docs/assets/celular-treino.png" width="245" alt="Painel Treino no celular: BPM detectado e controle de velocidade de 50% a 150% sem mudar o tom">
</p>

## E no desktop também

No PC, o mixer completo mostra as quatro formas de onda coloridas lado a lado, junto com presets, trechos nomeados e atalhos de teclado.

<p align="center">
  <img src="docs/assets/mixer-desktop.png" alt="Mixer do Stemma no desktop: quatro faixas (Voz, Bateria, Baixo e Outros) com forma de onda em blocos coloridos, trecho ativo destacado em loop, botão Treino e painel de Trechos à direita">
</p>

## Recursos

| Recurso | O que faz |
|---|---|
| 🎚️ **Mixer por stem** | Volume, pan, mute e solo em voz, bateria, baixo e outros. |
| ⚡ **Presets (prontos e seus)** | Original, Sem voz, Sem bateria, Sem baixo, Só voz — e salve seus próprios presets. |
| 🔁 **Trechos e loop** | Salve vários trechos nomeados por música, marque com precisão de 0,1 s e repita em loop. |
| 🎯 **Velocidade de treino (BPM)** | Detecta o BPM e desacelera ou acelera (50–150%) sem mudar o tom da música. |
| 📚 **Biblioteca e repertórios** | Busca, filtros, capas em LED, repertórios na ordem do show e o mix de cada música salvo do jeito que você deixou. |
| ☁️ **Backup opcional no Google Drive** | Guarde biblioteca, banco e stems na sua própria conta do Drive, controle o espaço no PC e restaure num PC novo. |
| 💾 **Exportar** | Baixe a sua mixagem em MP3 ou WAV. |
| 📊 **Loudness** | LUFS e true peak de cada música. |
| ⌨️ **Atalhos** | No desktop: espaço toca, 1–4 silenciam, ⇧1–4 dão solo, P/T alternam preset e trecho, L liga o loop, A/B marcam pontas. |
| 🔄 **Atualiza sozinho** | Quando sai uma versão nova, o próprio app avisa e se atualiza, sem você ir até o PC. |

## Seu PC, suas músicas

Por padrão, tudo roda localmente: o download, a separação e o mixer — sem conta e sem assinatura. No celular, o acesso fica restrito aos seus dispositivos dentro da sua rede Tailscale. Se quiser backup na nuvem ou liberar espaço no disco, você pode conectar opcionalmente a sua própria conta do Google Drive.

## Instalar

**Você precisa de:** Windows 11, placa de vídeo NVIDIA com driver instalado e uns 6 GB livres (mais ~50 MB por música). Sem GPU NVIDIA o Stemma funciona, mas a separação na CPU é bem mais lenta.

1. Baixe o `Stemma-Setup-vX.Y.Z.exe` da [última versão](https://github.com/Arthur-Luciani/stemma/releases/latest).
2. Abra. O instalador não tem assinatura de código, então o Windows avisa: clique em **Mais informações → Executar assim mesmo**.
3. Escolha onde guardar as músicas. Portas, HTTPS e Tailscale o instalador resolve sozinho e só pergunta quando precisa de você.
4. No fim, clique em **Abrir o Stemma** ou aponte o celular para o QR code.

Para atualizar, é só aceitar o aviso de versão nova no app ou rodar o instalador da versão nova. Se a atualização falhar, ele volta para a versão anterior com o banco intacto. Detalhes, rollback e logs estão em [docs/operacao.md](docs/operacao.md).

## Feito com

[audio-separator](https://github.com/nomadkaraoke/python-audio-separator) + BS-RoFormer SW (separação) · [yt-dlp](https://github.com/yt-dlp/yt-dlp) (download) · [FFmpeg](https://ffmpeg.org/) · [FastAPI](https://fastapi.tiangolo.com/) · [React](https://react.dev/) + [Vite](https://vite.dev/) · Web Audio API · [Tailscale](https://tailscale.com/)

## Uso responsável

O Stemma é feito para estudo e uso pessoal. Respeite os direitos autorais e os termos de uso dos serviços de onde vêm as músicas, e não redistribua stems de obras protegidas.

## Para desenvolvedores

Backend em FastAPI + SQLite, frontend em React + TypeScript, servidos juntos por um único processo que roda como serviço do Windows. Para rodar em dev, veja [docs/desenvolvimento.md](docs/desenvolvimento.md). Arquitetura, regras e comandos estão no [CLAUDE.md](CLAUDE.md), e as decisões de arquitetura em [docs/decisions](docs/decisions).

## Licença

[MIT](LICENSE) © Arthur Luciani

[^tempo]: Medido no PC de referência, com GPU NVIDIA, contando o download.
