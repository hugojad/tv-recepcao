# TV da recepção B43

## Links

- **Abrir na TV:** https://hugojad.github.io/tv-recepcao/ (aperte **OK** ou clique para entrar em tela cheia)
- **Enviar arquivos:** https://github.com/hugojad/tv-recepcao/upload/main/midia
- **Ver ou apagar arquivos:** https://github.com/hugojad/tv-recepcao/tree/main/midia

Não coloque nada confidencial: o repositório e a página são públicos.

## Trocar o conteúdo

Abra o link **Enviar arquivos**, arraste os arquivos e confirme em **Commit changes**.
A TV pega a mudança sozinha, normalmente em 1 a 3 minutos, na próxima troca de tela.

- **Substituir:** envie outro arquivo com o mesmo nome.
- **Remover:** abra o arquivo no GitHub e use **... > Delete file**.

| Tipo | Formatos |
|---|---|
| Imagem | JPG, PNG, GIF, WEBP, SVG (ideal: 1920 x 1080) |
| Vídeo | MP4 (H.264) ou WEBM, até 25 MB pelo site do GitHub |
| Animação | arquivo HTML, ou uma pasta com `index.html` dentro |

## Controlar pelo nome do arquivo

| Quero | Exemplo |
|---|---|
| Definir a ordem | `01-promo.jpg`, `02-video.mp4` |
| Definir o tempo na tela | `01-promo-15s.jpg` |
| Tirar do ar depois de uma data | `03-natal-ate-2027-12-25.jpg` |
| Começar numa data | `04-campanha-de-2027-02-01.jpg` |
| Pausar sem apagar | comece com `_`: `_05-antigo.jpg` |

Dá para combinar: `03-promo-12s-de-2027-01-05-ate-2027-01-20.jpg`

## Ajustes gerais (`config.json`)

- `segundos_imagem` e `segundos_animacao`: tempo padrão de cada tela.
- `transicao_segundos`: duração da transição.
- `ajuste`: `"inteira"` mostra a arte toda; `"preencher"` ocupa a tela e pode cortar as bordas.
- `som_nos_videos`: `true` tenta tocar com som. Muitos navegadores bloqueiam; nesse caso o vídeo toca mudo.
- `verificar_a_cada_segundos`: intervalo entre as verificações (mínimo 10).

Alterações no `index.html` só aparecem depois de recarregar a página na TV.
