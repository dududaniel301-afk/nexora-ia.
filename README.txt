NEXORA IA v2.0 — GUIA RÁPIDO DE INSTALAÇÃO E EXECUÇÃO

ESTRUTURA DO PROJETO
- server.js: servidor Node.js / Express e integração segura com a API Gemini
- package.json: dependências do projeto
- public/index.html: estrutura completa das telas, modais e navegação
- public/style.css: temas (Escuro, Claro, Automático), formatação de mensagens e responsividade
- public/app.js: lógica completa de personagens, múltiplos personagens, cena inicial, memória e ajustes

COMO RODAR LOCALMENTE OU NO REPLIT / RENDER / RAILWAY
1. Certifique-se de ter Node.js 18+ instalado.
2. Instale as dependências:
   npm install
3. Configure a variável de ambiente / Secret:
   GEMINI_API_KEY = sua_chave_do_google_ai_studio
   (Opcional) GEMINI_MODEL = gemini-2.5-flash
4. Inicie o servidor:
   npm start
5. Acesse http://localhost:3000 no navegador.
