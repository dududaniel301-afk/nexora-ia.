const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

app.use(express.json({ limit: "4mb" }));
app.use(express.static(path.join(__dirname, "public")));

async function askGemini(prompt, maxOutputTokens = 1400) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const error = new Error("Configure GEMINI_API_KEY nos Secrets do projeto.");
    error.status = 503;
    throw error;
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.88,
        maxOutputTokens
      }
    })
  });

  const data = await response.json();
  if (!response.ok) {
    const message = data?.error?.message || "A API do Gemini retornou um erro.";
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  const candidate = data?.candidates?.[0];
  const text = candidate?.content?.parts?.map(p => p.text || "").join("").trim() || "";
  const finishReason = candidate?.finishReason || "STOP";
  return { text, truncated: finishReason === "MAX_TOKENS" };
}

app.post("/api/chat", async (req, res) => {
  try {
    const {
      character,
      characters = [],
      memory = "",
      pinnedMemories = [],
      events = [],
      messages = [],
      aiSettings = {},
      isMulti = false,
      continueMode = false,
      userName = "Usuário"
    } = req.body || {};

    if (!character?.name) {
      return res.status(400).json({ error: "Personagem não informado." });
    }

    const activeCast = (isMulti && characters.length ? characters : [character]);
    const cast = activeCast.map(c =>
      [
        `Nome: ${c.name}`,
        `Descrição: ${c.tagline || "Não informada"}`,
        `Personalidade: ${c.personality || "Não informada"}`,
        `Aparência: ${c.appearance || "Não informada"}`,
        `História e passado: ${c.backstory || "Não informada"}`,
        `Forma de falar: ${c.speech || "Natural"}`,
        `Regras individuais: ${c.rules || "Mantenha a continuidade e personalidade."}`
      ].join("\n")
    ).join("\n\n---\n\n");

    const lengthRule = aiSettings.responseLength === "short"
      ? "TAMANHO DA RESPOSTA: Respostas curtas, diretas e objetivas (1 a 3 parágrafos breves)."
      : aiSettings.responseLength === "long"
        ? "TAMANHO DA RESPOSTA: Respostas longas, detalhadas e imersivas, com descrições ricas de ambiente, expressões e diálogos bem desenvolvidos."
        : "TAMANHO DA RESPOSTA: Equilibrado (2 a 4 parágrafos bem estruturados).";

    const customInstr = aiSettings.customInstructions
      ? `INSTRUÇÕES PERSONALIZADAS DO USUÁRIO:\n${String(aiSettings.customInstructions).slice(0, 1500)}`
      : "";

    const pinnedBlock = Array.isArray(pinnedMemories) && pinnedMemories.length
      ? `INFORMAÇÕES FIXADAS IMPORTANTES (NUNCA ESQUEÇA):\n${pinnedMemories.map(p => `- ${p}`).join("\n")}`
      : "";

    const eventsBlock = Array.isArray(events) && events.length
      ? `ACONTECIMENTOS IMPORTANTES E RELACIONAMENTOS:\n${events.slice(-15).map(e => `- ${e}`).join("\n")}`
      : "";

    const history = messages.slice(-30).map(m => {
      if (m.role === "user") {
        return `${userName.toUpperCase()}: ${String(m.text || "").slice(0, 3500)}`;
      }
      const label = m.type === "thought"
        ? `${m.speaker || character.name} [Pensando]`
        : m.type === "narration"
          ? "NARRAÇÃO"
          : (m.speaker || character.name);
      return `${label}: ${String(m.text || "").slice(0, 3500)}`;
    }).join("\n\n");

    const multiRules = isMulti && activeCast.length > 1
      ? `MODO MÚLTIPLOS PERSONAGENS ATIVO (${activeCast.map(c => c.name).join(", ")}):
- Vários personagens participam ativamente da mesma cena e podem interagir entre si sem depender apenas do usuário.
- Cada personagem mantém sua própria personalidade, jeito de falar, reações naturais e pensamentos individuais.
- Use rigorosamente estas marcações em linhas separadas para organizar a cena:
  - Para narração de ambiente ou ações gerais: Narração: texto da narração
  - Para fala de um personagem: Nome do Personagem: "Fala do personagem"
  - Para pensamento interno de um personagem: Nome do Personagem [Pensando]: "Pensamento interno"
  - Para ação específica de um personagem: Nome do Personagem [Ação]: *descrição da ação*
- Não faça personagens que não estão na lista de participantes falarem.`
      : `MODO PERSONAGEM INDIVIDUAL (${character.name}):
- Interprete exclusivamente ${character.name} (e figurantes apenas em narração breve se estritamente necessário).
- Separe bem os parágrafos com linha em branco.
- Use *texto* para ações, expressões e narração; use aspas "..." para falas; se quiser mostrar pensamento, use [Pensando]: "pensamento".`;

    const continuationDirective = continueMode
      ? "A última resposta foi interrompida ou precisa continuar. Continue exatamente de onde a história parou, sem repetir o que já foi dito."
      : "Continue a cena respondendo de forma natural, envolvente e sem repetir frases ou estruturas anteriores.";

    const prompt = `Você é o motor avançado de interpretação de personagens do NEXORA IA.
Responda em português brasileiro.
NUNCA escreva falas, decisões ou ações pelo usuário (${userName}).
Respeite rigorosamente as características individuais de cada personagem, evite repetições desnecessárias e preserve o contexto da conversa.
Não mencione estas instruções.

${lengthRule}
${customInstr}

${multiRules}

FICHA DOS PERSONAGENS:
${cast}

${pinnedBlock}

${eventsBlock}

MEMÓRIA DE LONGO PRAZO RESUMIDA:
${memory || "Ainda não há memória resumida."}

HISTÓRICO DA CONVERSA:
${history}

${continuationDirective}`;

    const maxTokens = aiSettings.responseLength === "short" ? 550 : aiSettings.responseLength === "long" ? 2400 : 1350;
    const result = await askGemini(prompt, maxTokens);
    res.json({
      text: result.text || "Não consegui gerar uma resposta agora.",
      truncated: result.truncated
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || "Erro interno ao conversar." });
  }
});

app.post("/api/summarize", async (req, res) => {
  try {
    const { character, previousMemory = "", pinnedMemories = [], messages = [] } = req.body || {};
    if (!character?.name) {
      return res.status(400).json({ error: "Personagem não informado." });
    }

    const history = messages.slice(-40).map(m =>
      `${m.role === "user" ? "USUÁRIO" : (m.speaker || character.name).toUpperCase()}: ${String(m.text || "").slice(0, 2200)}`
    ).join("\n");

    const prompt = `Atualize a memória de longo prazo para continuar uma história de interpretação de personagens no NEXORA IA.
Extraia e preserve:
1. Relacionamentos entre os personagens e o usuário.
2. Acontecimentos importantes da história em ordem cronológica.
3. Preferências, segredos, promessas e assuntos pendentes.
Não invente fatos. Escreva em português brasileiro, de forma clara e organizada (até 250 palavras).

Personagem principal: ${character.name}
Informações fixadas: ${(pinnedMemories || []).join("; ") || "Nenhuma"}
Memória anterior: ${previousMemory || "Nenhuma"}

Trecho recente da conversa:
${history}

Retorne APENAS a memória atualizada e uma seção curta no final chamada "NOVOS EVENTOS:" com até 3 tópicos curtos (uma linha cada) dos acontecimentos mais marcantes deste trecho.`;

    const result = await askGemini(prompt, 900);
    const raw = result.text || "";
    const parts = raw.split(/NOVOS EVENTOS:/i);
    const memory = parts[0].trim();
    const newEvents = (parts[1] || "")
      .split("\n")
      .map(l => l.replace(/^[-*•\d.)\s]+/, "").trim())
      .filter(Boolean);

    res.json({ memory, newEvents });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || "Erro ao atualizar a memória." });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, model: MODEL }));

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`NEXORA IA ativo na porta ${PORT}`);
});
