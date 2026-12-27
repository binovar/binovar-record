---
name: binovar-transcrever
description: Transcreve um áudio ou vídeo enviado e devolve transcrição com tempos, resumo e próximos passos no padrão do Binovar Recorder (PT, EN, HE).
---

# Transcrever no padrão Binovar Recorder

Usa o mesmo motor do app [binovar-record](https://github.com/binovar/binovar-record), dentro de um chat de IA, e acrescenta o resumo: recebe um áudio ou vídeo (mp3, m4a, wav, ogg, opus, webm, mp4, mov…), transcreve com Whisper no próprio computador e devolve **título, resumo, próximos passos e transcrição com tempos**, no mesmo formato do botão "Exportar TXT" do app.

Use quando o usuário mandar um áudio/vídeo (reunião, ligação, mensagem de voz do WhatsApp, gravação de tela) e pedir para transcrever, resumir, "o que foi combinado", atas ou próximos passos.

## 1. Achar o arquivo

- Anexo no chat: está em `/mnt/user-data/uploads/` (ou `/mnt/project-files/uploads/` num projeto). O nome pode vir com um prefixo de id: use o caminho salvo, mas fale do arquivo pelo nome que o usuário deu.
- Arquivo no computador do usuário: copie para o container com as ferramentas de pasta (`device_stage_files`).
- Link direto (https): baixe com `curl -L` para uma pasta nova e vazia.

## 2. Transcrever (Whisper local, grátis)

O motor é o mesmo do app: Whisper `small` (opção "leve", padrão) ou `large-v3-turbo` (opção "melhor"), com detecção de voz Silero para pular silêncio, pedaços de ~30 s cortados num momento quieto (cada pedaço detecta o próprio idioma, então uma conversa que troca de português para hebraico sai certa) e remoção das frases fantasma que o Whisper "ouve" no silêncio ("Legendas pela comunidade Amara.org", "תודה שצפיתם"…).

1. Dependências (uma vez por sessão): `pip install -q faster-whisper` e confira `ffmpeg -version`. Se faltar ffmpeg: `apt-get install -y ffmpeg` (ou `pip install -q imageio-ffmpeg` e use o binário dele).
2. O script está nesta skill em `scripts/transcrever.py`. Se a pasta da skill não for acessível no ambiente, copie-o para `/tmp/binovar-transcrever/` (pasta só de scripts, separada do áudio).
3. Rode: `python3 -I <pasta-da-skill>/scripts/transcrever.py "<arquivo>" --saida "<pasta-de-saida>"`
   - `--modelo best` quando o áudio for ruim, tiver muito hebraico ou o usuário pedir mais precisão (mais lento, baixa ~1,5 GB uma vez).
   - `--idioma pt|en|he` só se o usuário disser o idioma; o padrão `auto` detecta por pedaço.
   - Áudio longo: o modelo leve faz ~1 h de reunião em alguns minutos com CPU; avise antes se passar de 1 h e rode com `timeout` alto (ou em segundo plano).
4. Saída na pasta: `transcript.txt` (`[mm:ss] texto`), `transcript.srt` e `segments.json` (segmentos com `start`, `end`, `text`, `lang`).

Alternativas, só se o local falhar (sem rede para baixar o modelo, máquina lenta demais):
- `OPENAI_API_KEY` no ambiente: o mesmo que o app faz com chave, `whisper-1` com `response_format=verbose_json` e `timestamp_granularities[]=segment`, em partes de no máximo 25 MB (corte com ffmpeg em partes de 3 min, opus 32 kbps).
- Conector ElevenLabs: `creative_transcribe_audio`.
Diga qual caminho foi usado se não for o local.

## 3. Resumo e próximos passos (o prompt do app)

Leia `transcript.txt` inteiro e escreva, você mesmo, seguindo as mesmas regras que o app manda para o modelo de resumo:

- **Título:** no máximo 8 palavras.
- **Resumo:** 3 a 6 frases curtas.
- **Próximos passos:** ações concretas que foram combinadas, com **quem** e **quando** se foi dito. Se nada foi combinado, escreva que não há.
- **Não invente** nada que não esteja na transcrição. Nome ou data duvidosa: marque com "(?)".
- Corrija na hora de resumir nomes que o Whisper escreveu errado só quando o contexto deixar óbvio (ex.: "David Misraí" → "David Mizrahi").

**Idioma da resposta** = o idioma em que o usuário escreveu o pedido (como o app, que resume no idioma da interface): português do Brasil, inglês ou hebraico. Em hebraico o texto é RTL: não misture marcadores que quebrem a direção. A transcrição fica sempre no idioma original falado.

## 4. Entregar

Gere `<nome-do-audio>-transcricao.txt` no formato do "Exportar TXT" do app e mande como arquivo (se o áudio veio do computador do usuário, grave também ao lado do original com `device_commit_files`). Junto, mande o `.srt` se o usuário pedir legenda.

Formato do arquivo (rótulos conforme o idioma):

| | PT | EN | HE |
|---|---|---|---|
| Resumo | Resumo | Summary | סיכום |
| Próximos passos | Próximos passos | Next steps | צעדים הבאים |
| Transcrição | Transcrição | Transcript | תמלול |

```
<Título>
<data de hoje ou da gravação> · <duração mm:ss>

Resumo
<resumo>

Próximos passos
- <ação, quem, quando>

Transcrição
[00:00] <texto>
[00:09] <texto>

Binovar Recorder · binovar.ai
```

Na mensagem do chat: título, resumo e próximos passos (curtos), o arquivo anexado, e uma linha com duração e idiomas detectados. Não cole a transcrição inteira no chat se passar de ~40 linhas.

Exemplo de resposta em português:

> **Proposta e contrato da semana**
> Sara Levi e David Mizrahi alinharam a proposta para o cliente. Ficou combinado o envio até sexta e a revisão do contrato na segunda. Avraham Cohen será atualizado amanhã.
> **Próximos passos**
> - David Mizrahi envia a proposta até sexta-feira.
> - Rachel Azulay revisa o contrato na segunda-feira.
> 00:41 · Português + עברית · [reuniao-transcricao.txt]

Nos exemplos, nomes fictícios são sempre judaicos (Avraham Cohen, Sara Levi, David Mizrahi, Rachel Azulay, Yossef Peretz).

O script lê o WAV com numpy de propósito, porque algumas versões do PyAV quebram o carregamento de áudio do faster-whisper.
