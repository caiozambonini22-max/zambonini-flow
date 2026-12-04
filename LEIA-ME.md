# Zambonini Flow — seu ManyChat próprio para WhatsApp

## Jeito mais fácil (Windows)
Dê dois cliques no **INICIAR.bat**. Na primeira vez ele instala o Node (se faltar), baixa o túnel da Cloudflare e pede uma senha pro painel (usuário: **caio**).
A janela preta mostra o **ENDEREÇO PÚBLICO** (https://…trycloudflare.com), que vai no webhook da Meta. Esse endereço muda toda vez que reinicia: quando reiniciar, atualize a URL do webhook no painel da Meta.
O token do Instagram é lido direto do `C:\StoriesManager\config.json`: atualizou lá, vale aqui também.

## Rodar no PC (manual)
1. Instale o Node.js 18 ou mais novo (nodejs.org).
2. Descompacte esta pasta, abra o terminal dentro dela e rode:
   ```
   node server.js
   ```
3. Abra **http://localhost:3000**. Tudo fica salvo no `data.json` da pasta.

Para proteger o painel com senha (obrigatório se for colocar na internet):
```
PANEL_USER=caio PANEL_PASSWORD=suasenha WEBHOOK_TOKEN=algumsegredo node server.js
```
(No Windows/PowerShell: `$env:PANEL_PASSWORD="suasenha"; node server.js`)

## Ligar no WhatsApp (Evolution API que você já usa)
1. O servidor precisa de um endereço público (VPS, Railway, Render, ou `ngrok http 3000` para testar).
2. No painel: **Configurações → WhatsApp (Evolution)** → preencha URL, API Key e instância.
3. Clique **Testar conexão** e depois **Configurar webhook automaticamente**
   (ou cole manualmente `https://SEU-ENDERECO/webhook/evolution` na Evolution com o evento MESSAGES_UPSERT).
4. Se o mesmo número já tem webhook do n8n, a Evolution só aceita um por instância: use outra instância ou faça o n8n repassar para este webhook.

## Ligar no Instagram (API oficial da Meta)
Passo a passo completo dentro do painel em **Configurações → Instagram**. Resumo:
1. developers.facebook.com → Criar app → caso de uso "Gerenciar mensagens e conteúdo no Instagram".
2. Adicione sua conta profissional, gere o token e cole no painel.
3. Webhook: `https://SEU-ENDERECO/webhook/instagram` + token de verificação mostrado no painel; assine messages, messaging_postbacks e comments.
4. Coloque o app em modo Live e libere "Permitir acesso às mensagens" no app do Instagram.
5. Use o modelo **Comentário → DM** ou o gatilho "Comentário no Instagram" em qualquer automação.

Regras do Instagram: mensagens só até 24h depois da última do cliente; no comentário→DM vai 1 mensagem e o resto só depois que ele responder (por isso o 1º envio tem botão). O token vence em 60 dias.

## O que tem (equivalente ao ManyChat)
- **Automações** com construtor visual: Mensagem (texto, botões, imagem, vídeo, áudio, arquivo, pergunta com validação que salva em campo, pausa "digitando"), Ação, Condição, Randomizador A/B, Atraso inteligente, Iniciar outra automação, bloco de IA (Claude) e Comentário. Desfazer/refazer, duplicar, organizar, zoom, estatística por bloco e por botão, pastas, modelos prontos.
- **Gatilhos**: palavra-chave (contém / exato / começa com), novo contato, link/QR de referência, tag adicionada, campo alterado.
- **Básico**: mensagem de boas-vindas, resposta padrão (sempre ou 1x por dia), lista de palavras-chave. SAIR/PARAR descadastra, VOLTAR recadastra.
- **Inbox**: conversas abertas/fechadas, atribuir à equipe, notas internas, respostas rápidas com "/", enviar mídia ou automação, o bot pausa sozinho quando você responde (pelo painel **ou pelo celular**) e volta depois do tempo configurado.
- **Contatos**: busca, filtros (tag, campo, sistema, sequência, segmento), segmentos salvos, ações em massa, importar/exportar CSV, ficha completa.
- **Transmissões**: público filtrado, variáveis, mídia, automação depois, intervalo entre envios, agendamento.
- **Sequências**: mensagens espaçadas em minutos/horas/dias.
- **Crescimento**: link wa.me com ref, QR code para o balcão, botão de WhatsApp para site — com contagem de entradas e tag automática.
- **Configurações**: tags, campos personalizados, equipe, respostas rápidas, IA, logs, backup/restauração.
- **📱 Testar bot**: simulador de WhatsApp no próprio painel (botões clicáveis, ⏩ pula atrasos, ↺ recomeça como contato novo).

## Observações
- No WhatsApp não oficial, botões aparecem numerados (1️⃣ 2️⃣ 3️⃣); o cliente responde o número ou o texto.
- Mídia precisa ser uma URL pública (ex: link do Supabase Storage).
- Transmissões grandes por API não oficial podem bloquear o número: use intervalo de vários segundos.
- Abrindo só o `index.html` sem servidor, funciona em modo local (para montar e testar fluxos no simulador; não envia WhatsApp).
