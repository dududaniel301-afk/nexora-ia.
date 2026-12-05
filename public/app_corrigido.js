'use strict';

const $ = id => document.getElementById(id);
const STORE = 'nexora.ia.v4';

const colors = {
  purple: '#9b62ed',
  blue: '#3988ee',
  pink: '#e65ca8',
  red: '#e05258',
  green: '#32ad78',
  cyan: '#20a9bd',
  orange: '#e68b35'
};

const wallpapers = [
  { id: 'none', label: 'Padrão', css: 'none' },
  { id: 'nebula', label: 'Nebulosa', css: 'radial-gradient(circle at 20% 20%, rgba(155,98,237,0.22), transparent 50%), radial-gradient(circle at 80% 80%, rgba(57,136,238,0.18), transparent 50%)' },
  { id: 'midnight', label: 'Noite Estrelada', css: 'radial-gradient(circle at 50% 0%, rgba(32,169,189,0.18), transparent 60%)' },
  { id: 'sunset', label: 'Crepúsculo', css: 'linear-gradient(160deg, rgba(230,92,168,0.14), rgba(230,139,53,0.12))' }
];

// Migração segura de versões anteriores
let migrated = null;
try {
  migrated = JSON.parse(
    localStorage.getItem('nexora.ia.v3') ||
    localStorage.getItem('nexora.ia.v2') ||
    localStorage.getItem('projectPersona.v1') ||
    'null'
  );
} catch {}

let state;
try {
  state = JSON.parse(localStorage.getItem(STORE) || 'null');
} catch {
  state = null;
}

const defaultSettings = {
  theme: 'dark',
  color: migrated?.color || 'purple',
  fontSize: Number(migrated?.fontSize) || 15,
  fontFamily: 'Inter, system-ui, sans-serif',
  paragraphSpacing: 14,
  bubbleStyle: 'rounded',
  wallpaper: 'none',
  customWallpaper: '',
  userName: 'Você',
  showTimestamps: true,
  showNames: true,
  autoScroll: true,
  responseLength: 'balanced',
  customInstructions: ''
};

state ||= {
  characters: migrated?.characters || [],
  chats: migrated?.chats || {},
  memories: migrated?.memories || {},
  pinnedMemories: {},
  events: {},
  activeId: null,
  participants: migrated?.participants || [],
  recentIds: [],
  activeCategory: 'Todos',
  homeTab: 'chats',
  settings: { ...defaultSettings },
  stats: { totalSeconds: 0 }
};

state.characters ||= [];
state.chats ||= {};
state.memories ||= {};
state.pinnedMemories ||= {};
state.events ||= {};
state.participants ||= [];
state.recentIds ||= [];
state.activeCategory ||= 'Todos';
state.homeTab ||= 'chats';
state.settings = { ...defaultSettings, ...(state.settings || {}) };
state.stats ||= { totalSeconds: 0 };

// Garante campos novos nos personagens existentes
state.characters = state.characters.map(c => ({
  category: 'Geral',
  favorite: false,
  isPrivate: false,
  chatMode: 'single',
  defaultParticipants: [c.id],
  firstMessage: '',
  initialScene: '',
  gallery: c.photo ? [c.photo] : [],
  ...c
}));

if (!state.characters.length) {
  const defaultId = crypto.randomUUID();
  state.characters.push({
    id: defaultId,
    name: 'Evelyn',
    category: 'Romance',
    favorite: true,
    isPrivate: false,
    chatMode: 'single',
    defaultParticipants: [defaultId],
    tagline: 'A estudante de literatura que esconde mais do que revela',
    personality: 'Inteligente, observadora, reservada e irônica. Quando ganha confiança, demonstra carinho e humor sutil.',
    appearance: 'Cabelos castanhos ondulados, olhar expressivo e estilo elegante com casaco escuro.',
    backstory: 'Estuda literatura clássica e deseja ser compreendida além de sua imagem séria.',
    speech: 'Fala naturalmente, com frases bem construídas e humor sutil.',
    firstMessage: '',
    initialScene: `A biblioteca estava silenciosa no fim da tarde, iluminada apenas pelos raios dourados que atravessavam as janelas altas.
Evelyn: *Ela fecha o livro que estava lendo e apoia o queixo na mão, observando você se aproximar.* "Pensei que ninguém mais viesse até este andar hoje. Estava procurando algum livro específico ou só fugindo do barulho?"`,
    rules: 'Não narre ações ou falas do usuário. Mantenha continuidade.'
  });
}

let busy = false;
let pendingPhoto = '';
let pendingGallery = [];
let editingMessageIndex = null;
let sessionStart = Date.now();

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify(state));
    return true;
  } catch (e) {
    alert('O armazenamento do navegador está cheio. Tente usar imagens menores ou exportar e limpar conversas antigas.');
    return false;
  }
}

function active() {
  return state.characters.find(c => c.id === state.activeId);
}

function apiCharacter(c) {
  if (!c) return c;
  const { photo, gallery, ...safe } = c;
  return safe;
}

function chat(id = state.activeId) {
  if (!id) return [];
  state.chats[id] ||= [];
  return state.chats[id];
}

function esc(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

// =========================================================
// 2. SISTEMA DE MENSAGENS: asteriscos, parágrafos, falas, narração e pensamentos
// =========================================================
function formatInlineAsterisks(raw = '') {
  const source = String(raw);
  // Remove asteriscos visíveis e aplica destaque escuro apenas nas palavras entre asteriscos
  const regex = /(\*\*[^*]+?\*\*|\*[^*]+?\*)/g;
  let out = '';
  let lastIndex = 0;

  for (const match of source.matchAll(regex)) {
    if (match.index > lastIndex) {
      out += formatQuotes(esc(source.slice(lastIndex, match.index)));
    }
    const token = match[0];
    const isDouble = token.startsWith('**');
    const cleanText = token.slice(isDouble ? 2 : 1, isDouble ? -2 : -1);
    out += `<span class="asterisk-text">${esc(cleanText)}</span>`;
    lastIndex = match.index + token.length;
  }

  if (lastIndex < source.length) {
    out += formatQuotes(esc(source.slice(lastIndex)));
  }
  return out;
}

function formatQuotes(escapedText) {
  // Destaca falas entre aspas
  return escapedText.replace(/(&quot;[^&]+?&quot;|"[^"]+?")/g, '<span class="message-dialogue">$1</span>');
}

function formatMessage(text = '') {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  // Separa automaticamente por parágrafos (linhas em branco ou quebras de linha)
  const blocks = normalized
    .split(/\n{2,}|\n/)
    .map(p => p.trim())
    .filter(Boolean);

  if (!blocks.length) return '';

  return `<div class="msg-paragraphs">${blocks.map(block => {
    // Detecta bloco explícito de narração
    const narrMatch = block.match(/^Narra[çc][ãa]o:\s*(.+)$/i);
    if (narrMatch) {
      return `<div class="msg-paragraph msg-narration-block">${formatInlineAsterisks(narrMatch[1])}</div>`;
    }

    // Detecta bloco de pensamento: Nome [Pensando]: ... ou [Pensando]: ...
    const thoughtMatch = block.match(/^(?:([^:\[\]]+?)\s*)?\[Pensando\]:\s*(.+)$/i);
    if (thoughtMatch) {
      const who = thoughtMatch[1] ? `${esc(thoughtMatch[1].trim())} · Pensando` : 'Pensando';
      return `<div class="msg-paragraph msg-thought-block"><span class="thought-tag">💭 ${who}</span>${formatInlineAsterisks(thoughtMatch[2])}</div>`;
    }

    // Detecta ação específica: Nome [Ação]: ...
    const actionMatch = block.match(/^([^:\[\]]+?)\s*\[A[çc][ãa]o\]:\s*(.+)$/i);
    if (actionMatch) {
      const cleanAction = actionMatch[2].replace(/^\*+|\*+$/g, '');
      return `<div class="msg-paragraph"><span class="asterisk-text">${esc(cleanAction)}</span></div>`;
    }

    return `<div class="msg-paragraph">${formatInlineAsterisks(block)}</div>`;
  }).join('')}</div>`;
}

function initials(n) {
  return esc((n || '?').trim()[0]?.toUpperCase() || '?');
}

function avatar(c, cls = 'avatar') {
  return c?.photo
    ? `<span class="${cls} has-photo"><img src="${c.photo}" alt="Foto de ${esc(c.name)}"></span>`
    : `<span class="${cls}">${initials(c?.name)}</span>`;
}

// =========================================================
// 1. TELA INICIAL E NAVEGAÇÃO (Botões imediatos, ocultos no chat, visíveis ao voltar)
// =========================================================
function updateNavVisibility(screenId) {
  const isChat = screenId === 'chatScreen';
  const bottomNav = $('bottomNav');
  // Botões Ajustes, Personagens e Conversas aparecem na tela inicial/principal e somem ao entrar numa conversa
  bottomNav.hidden = isChat;
  $('topExportChatBtn').hidden = !isChat;

  document.querySelectorAll('.screen').forEach(s => {
    s.hidden = s.id !== screenId;
    s.classList.toggle('no-bottom-nav', isChat);
  });

  $('backBtn').style.display = screenId === 'homeScreen' ? 'none' : 'grid';

  $('navChats').classList.toggle('active', screenId === 'homeScreen' && state.homeTab === 'chats');
  $('navCharacters').classList.toggle('active', screenId === 'homeScreen' && state.homeTab === 'characters');
  $('navSettings').classList.toggle('active', screenId === 'settingsScreen');
}

function show(screenId) {
  updateNavVisibility(screenId);
}

function registerRecent(id) {
  state.recentIds = [id, ...state.recentIds.filter(x => x !== id)].slice(0, 10);
}

// =========================================================
// 8. CENA INICIAL AUTOMÁTICA & ABERTURA DE CONVERSA
// =========================================================
function parseAssistantLines(rawText, mainChar, participants) {
  const lines = String(rawText || '').split('\n').map(x => x.trim()).filter(Boolean);
  const parsed = [];

  for (const line of lines) {
    // Narração explícita
    if (/^Narra[çc][ãa]o:/i.test(line)) {
      parsed.push({
        role: 'assistant',
        type: 'narration',
        speaker: mainChar.name,
        text: line,
        at: Date.now()
      });
      continue;
    }

    // Pensamento explícito: Nome [Pensando]: texto
    const thoughtMatch = line.match(/^([^:\[\]]+?)\s*\[Pensando\]:\s*(.+)$/i);
    if (thoughtMatch) {
      const spk = thoughtMatch[1].trim();
      const known = participants.find(p => p.name.toLowerCase() === spk.toLowerCase());
      parsed.push({
        role: 'assistant',
        type: 'thought',
        speaker: known ? known.name : spk,
        text: line,
        at: Date.now()
      });
      continue;
    }

    // Fala ou ação com nome: Nome: texto
    const speakerMatch = line.match(/^\[?([^:\]]{1,50})\]?:\s*(.+)$/);
    if (speakerMatch) {
      const spk = speakerMatch[1].trim();
      const known = participants.find(p => p.name.toLowerCase() === spk.toLowerCase());
      if (known) {
        parsed.push({
          role: 'assistant',
          type: 'dialogue',
          speaker: known.name,
          text: speakerMatch[2],
          at: Date.now()
        });
        continue;
      }
    }

    // Agrupa linhas consecutivas do mesmo personagem quando não há troca de falante
    const prev = parsed[parsed.length - 1];
    if (prev && prev.role === 'assistant' && prev.speaker === mainChar.name && !/^(Narra[çc][ãa]o:|[^:]+:)/i.test(line)) {
      prev.text += '\n\n' + line;
    } else {
      parsed.push({
        role: 'assistant',
        type: 'dialogue',
        speaker: mainChar.name,
        text: line,
        at: Date.now()
      });
    }
  }

  return parsed;
}

function openChat(id) {
  const c = state.characters.find(x => x.id === id);
  if (!c) return;

  state.activeId = id;
  registerRecent(id);

  // Configura participantes de acordo com o tipo de conversa do personagem
  if (c.chatMode === 'multi') {
    const saved = Array.isArray(c.defaultParticipants) && c.defaultParticipants.length
      ? c.defaultParticipants
      : [id];
    state.participants = saved.filter(x => state.characters.some(ch => ch.id === x));
    if (!state.participants.includes(id)) state.participants.unshift(id);
  } else {
    state.participants = [id];
  }

  // Cena inicial automática ou mensagem inicial ao abrir pela primeira vez
  const msgs = chat(id);
  if (msgs.length === 0) {
    const sceneText = (c.initialScene || '').trim() || (c.firstMessage || '').trim();
    if (sceneText) {
      const participants = state.participants.map(pid => state.characters.find(x => x.id === pid)).filter(Boolean);
      const initialEntries = parseAssistantLines(sceneText, c, participants);
      if (initialEntries.length) {
        msgs.push(...initialEntries);
      }
    }
  }

  $('continueBar').hidden = true;
  save();
  renderChat();
  show('chatScreen');
}

// =========================================================
// RENDERIZAÇÃO DA TELA INICIAL (CONVERSAS E PERSONAGENS)
// =========================================================
function getAllCategories() {
  const set = new Set(['Todos', 'Favoritos', 'Privados']);
  state.characters.forEach(c => {
    if (c.category && c.category.trim()) set.add(c.category.trim());
  });
  return [...set];
}

function renderRecent() {
  const recentChars = state.recentIds
    .map(id => state.characters.find(c => c.id === id))
    .filter(Boolean);

  const showRecent = state.homeTab === 'chats' && recentChars.length > 0;
  $('recentSection').hidden = !showRecent;
  if (!showRecent) return;

  $('recentList').innerHTML = recentChars.map(c => `
    <button class="recent-item" data-recent-id="${esc(c.id)}" title="Continuar com ${esc(c.name)}">
      ${avatar(c)}
      <span>${esc(c.name)}</span>
    </button>
  `).join('');

  $('recentList').querySelectorAll('[data-recent-id]').forEach(btn => {
    btn.onclick = () => openChat(btn.dataset.recentId);
  });
}

function renderCategoryPills() {
  const cats = getAllCategories();
  if (!cats.includes(state.activeCategory)) state.activeCategory = 'Todos';

  $('categoryPills').innerHTML = cats.map(cat => `
    <button type="button" class="cat-pill ${state.activeCategory === cat ? 'active' : ''}" data-cat="${esc(cat)}">
      ${esc(cat)}
    </button>
  `).join('');

  $('categoryPills').querySelectorAll('.cat-pill').forEach(btn => {
    btn.onclick = () => {
      state.activeCategory = btn.dataset.cat;
      renderHome();
    };
  });
}

function renderHome() {
  const isCharsTab = state.homeTab === 'characters';
  $('homeEyebrow').textContent = isCharsTab ? 'BIBLIOTECA' : 'SEU UNIVERSO';
  $('homeTitle').textContent = isCharsTab ? 'Personagens' : 'Conversas';

  renderRecent();
  renderCategoryPills();

  const q = $('searchInput').value.toLowerCase().trim();
  let list = [...state.characters];

  if (state.activeCategory === 'Favoritos') {
    list = list.filter(c => c.favorite);
  } else if (state.activeCategory === 'Privados') {
    list = list.filter(c => c.isPrivate);
  } else if (state.activeCategory !== 'Todos') {
    list = list.filter(c => (c.category || 'Geral').toLowerCase() === state.activeCategory.toLowerCase());
  }

  if (q) {
    list = list.filter(c =>
      (c.name || '').toLowerCase().includes(q) ||
      (c.tagline || '').toLowerCase().includes(q) ||
      (c.category || '').toLowerCase().includes(q)
    );
  }

  // Na aba Conversas, prioriza quem já tem histórico ou recentes
  if (!isCharsTab && !q && state.activeCategory === 'Todos') {
    list.sort((a, b) => {
      const lastA = (state.chats[a.id] || []).at(-1)?.at || 0;
      const lastB = (state.chats[b.id] || []).at(-1)?.at || 0;
      return lastB - lastA;
    });
  } else {
    // Na aba Personagens, favoritos primeiro
    list.sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));
  }

  $('chatList').innerHTML = list.map(c => {
    const msgs = state.chats[c.id] || [];
    const last = msgs.at(-1);
    const previewText = last
      ? esc(String(last.text || '').replace(/\*/g, '').slice(0, 75))
      : esc(c.tagline || 'Toque para iniciar a história');

    return `
      <div class="chat-row" role="button" tabindex="0" data-id="${esc(c.id)}">
        ${avatar(c)}
        <span class="chat-meta">
          <span class="chat-meta-top">
            <b>${esc(c.name)}</b>
            ${c.category ? `<span class="mini-tag">${esc(c.category)}</span>` : ''}
            ${c.chatMode === 'multi' ? `<span class="mini-tag multi">Grupo</span>` : ''}
            ${c.isPrivate ? `<span class="mini-tag">🔒 Privado</span>` : ''}
          </span>
          <small>${previewText}</small>
        </span>
        <span class="chat-row-right">
          <span class="chat-time">${last ? new Date(last.at || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
          <button type="button" class="fav-star-btn ${c.favorite ? 'active' : ''}" data-fav-id="${esc(c.id)}" title="Favoritar">${c.favorite ? '★' : '☆'}</button>
        </span>
      </div>
    `;
  }).join('');

  $('homeEmpty').hidden = list.length > 0;

  document.querySelectorAll('.chat-row[data-id]').forEach(row => {
    row.onclick = e => {
      if (e.target.closest('[data-fav-id]')) return;
      openChat(row.dataset.id);
    };
    row.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openChat(row.dataset.id);
      }
    };
  });

  document.querySelectorAll('[data-fav-id]').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      const ch = state.characters.find(x => x.id === btn.dataset.favId);
      if (ch) {
        ch.favorite = !ch.favorite;
        save();
        renderHome();
      }
    };
  });
}

// =========================================================
// RENDERIZAÇÃO DO CHAT & GERENCIAMENTO DE MENSAGENS (EDITAR, APAGAR, REGENERAR)
// =========================================================
function renderChat() {
  const c = active();
  if (!c) return;

  const isMulti = c.chatMode === 'multi';
  $('chatTitle').textContent = c.name;
  $('chatSub').textContent = isMulti
    ? `${state.participants.length} personagens na cena · Toque para perfil`
    : 'Toque para perfil, galeria e memória';

  $('groupBtn').hidden = !isMulti;
  $('chatAvatar').outerHTML = avatar(c, 'avatar').replace('<span ', '<span id="chatAvatar" ');

  $('cardName').textContent = c.name;
  $('cardModeBadge').textContent = isMulti ? 'Múltiplos personagens' : 'Individual';
  $('cardTagline').textContent = c.tagline || '';
  $('cardDescription').textContent = c.personality || 'Envie uma mensagem para iniciar a história.';

  const msgContainer = $('messages');
  msgContainer.className = `messages style-${state.settings.bubbleStyle || 'rounded'}`;

  const msgs = chat();
  msgContainer.innerHTML = msgs.map((m, idx) => {
    const isUser = m.role === 'user';
    const speakerName = isUser ? (state.settings.userName || 'Você') : (m.speaker || c.name);
    const timeStr = new Date(m.at || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    return `
      <div class="bubble ${isUser ? 'user' : 'character'}" data-msg-idx="${idx}">
        ${state.settings.showNames ? `<span class="speaker">${esc(speakerName)}</span>` : ''}
        ${formatMessage(m.text)}
        <div class="bubble-footer">
          ${state.settings.showTimestamps ? `<time>${timeStr}</time>` : '<span></span>'}
          <div class="msg-actions">
            <button type="button" class="msg-act-btn" data-edit-idx="${idx}" title="Editar">✎</button>
            ${!isUser ? `<button type="button" class="msg-act-btn" data-regen-idx="${idx}" title="Regenerar">↻</button>` : ''}
            <button type="button" class="msg-act-btn" data-del-idx="${idx}" title="Apagar">✕</button>
          </div>
        </div>
      </div>
    `;
  }).join('') || '<div class="muted" style="text-align:center;padding:24px;font-size:13px;">A história está pronta. Envie uma mensagem para começar.</div>';

  // Liga ações das mensagens individuais
  msgContainer.querySelectorAll('[data-edit-idx]').forEach(btn => {
    btn.onclick = () => {
      editingMessageIndex = Number(btn.dataset.editIdx);
      $('editMsgText').value = chat()[editingMessageIndex]?.text || '';
      $('editMsgDialog').showModal();
    };
  });

  msgContainer.querySelectorAll('[data-del-idx]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.delIdx);
      if (!confirm('Apagar esta mensagem?')) return;
      chat().splice(idx, 1);
      save();
      renderChat();
    };
  });

  msgContainer.querySelectorAll('[data-regen-idx]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.regenIdx);
      regenerateFromIndex(idx);
    };
  });

  if (state.settings.autoScroll) {
    msgContainer.scrollTop = msgContainer.scrollHeight;
  }
}

$('saveEditMsg').onclick = () => {
  if (editingMessageIndex === null) return;
  const val = $('editMsgText').value.trim();
  if (!val) return;
  if (chat()[editingMessageIndex]) {
    chat()[editingMessageIndex].text = val;
    save();
    renderChat();
  }
  editingMessageIndex = null;
  $('editMsgDialog').close();
};

$('closeEditMsg').onclick = $('cancelEditMsg').onclick = () => {
  editingMessageIndex = null;
  $('editMsgDialog').close();
};

function addMessage(role, text, speaker, type = 'dialogue') {
  chat().push({ role, text, speaker, type, at: Date.now() });
  save();
}

// =========================================================
// ENVIO, REGENERAÇÃO E CONTINUAÇÃO DE RESPOSTAS COM GEMINI
// =========================================================
async function requestAIResponse({ continueMode = false } = {}) {
  if (busy) return;
  const c = active();
  if (!c) return;

  busy = true;
  $('sendBtn').disabled = true;
  $('continueBar').hidden = true;

  const typing = document.createElement('div');
  typing.className = 'typing';
  typing.textContent = c.chatMode === 'multi'
    ? 'Os personagens estão interagindo...'
    : `${c.name} está escrevendo...`;
  $('messages').append(typing);
  if (state.settings.autoScroll) $('messages').scrollTop = $('messages').scrollHeight;

  try {
    const isMulti = c.chatMode === 'multi';
    const participants = isMulti
      ? state.participants.map(id => state.characters.find(x => x.id === id)).filter(Boolean)
      : [c];

    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        character: apiCharacter(c),
        characters: participants.map(apiCharacter),
        memory: state.memories[c.id] || '',
        pinnedMemories: state.pinnedMemories[c.id] || [],
        events: state.events[c.id] || [],
        messages: chat().slice(-30),
        aiSettings: {
          responseLength: state.settings.responseLength,
          customInstructions: state.settings.customInstructions
        },
        isMulti,
        continueMode,
        userName: state.settings.userName || 'Usuário'
      })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Erro ao conversar com o Gemini.');

    const entries = parseAssistantLines(data.text, c, participants);
    if (entries.length) {
      chat().push(...entries);
      save();
    } else {
      addMessage('assistant', 'Não consegui gerar uma resposta agora.', c.name);
    }

    renderChat();
    $('continueBar').hidden = !data.truncated;

    // Atualização automática da memória de longo prazo a cada 10 mensagens
    if (chat().length >= 10 && chat().length % 10 < 2) {
      updateMemory(c, true);
    }
  } catch (err) {
    addMessage('assistant', `Não consegui responder: ${err.message}`, c.name);
    renderChat();
  } finally {
    typing.remove();
    busy = false;
    $('sendBtn').disabled = false;
    $('messageInput').focus();
  }
}

async function send(e) {
  e.preventDefault();
  if (busy) return;
  const text = $('messageInput').value.trim();
  const c = active();
  if (!text || !c) return;

  $('messageInput').value = '';
  $('messageInput').style.height = 'auto';
  addMessage('user', text, state.settings.userName || 'Você');
  renderChat();
  await requestAIResponse({ continueMode: false });
}

async function regenerateFromIndex(idx) {
  if (busy) return;
  // Remove a mensagem alvo e qualquer sequência da IA imediatamente após ela
  while (chat().length > idx && chat()[idx].role === 'assistant') {
    chat().splice(idx, 1);
  }
  save();
  renderChat();
  await requestAIResponse({ continueMode: false });
}

$('regenLastBtn').onclick = () => {
  const msgs = chat();
  if (!msgs.length || busy) return;
  let lastAssistantIdx = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'assistant') lastAssistantIdx = i;
    else break;
  }
  if (lastAssistantIdx >= 0) {
    regenerateFromIndex(lastAssistantIdx);
  } else {
    requestAIResponse({ continueMode: false });
  }
};

$('continueBtn').onclick = () => requestAIResponse({ continueMode: true });

// =========================================================
// 5. MEMÓRIA DE LONGO PRAZO & ACONTECIMENTOS
// =========================================================
async function updateMemory(c, silent = false) {
  if (!c) return;
  try {
    const r = await fetch('/api/summarize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        character: apiCharacter(c),
        previousMemory: state.memories[c.id] || '',
        pinnedMemories: state.pinnedMemories[c.id] || [],
        messages: chat().slice(-40)
      })
    });
    const d = await r.json();
    if (r.ok && d.memory) {
      state.memories[c.id] = d.memory;
      if (Array.isArray(d.newEvents) && d.newEvents.length) {
        state.events[c.id] ||= [];
        d.newEvents.forEach(ev => {
          if (!state.events[c.id].includes(ev)) state.events[c.id].push(ev);
        });
      }
      save();
      if (!silent) {
        renderMemoryTab(c);
      }
    }
  } catch (e) {
    if (!silent) alert('Não foi possível resumir a memória agora.');
  }
}

function renderMemoryTab(c) {
  $('memoryEditor').value = state.memories[c.id] || '';
  const pins = state.pinnedMemories[c.id] || [];
  $('pinnedList').innerHTML = pins.length
    ? pins.map((p, i) => `<div class="pin-item"><span>📌 ${esc(p)}</span><button type="button" data-unpin="${i}" title="Remover">✕</button></div>`).join('')
    : '<p class="muted small-note">Nenhuma informação fixada ainda.</p>';

  $('pinnedList').querySelectorAll('[data-unpin]').forEach(btn => {
    btn.onclick = () => {
      state.pinnedMemories[c.id].splice(Number(btn.dataset.unpin), 1);
      save();
      renderMemoryTab(c);
    };
  });

  const evs = state.events[c.id] || [];
  $('eventsList').innerHTML = evs.length
    ? evs.map((ev, i) => `<div class="event-item"><span>• ${esc(ev)}</span><button type="button" data-del-ev="${i}" title="Remover">✕</button></div>`).join('')
    : '<p class="muted small-note">Nenhum acontecimento registrado ainda.</p>';

  $('eventsList').querySelectorAll('[data-del-ev]').forEach(btn => {
    btn.onclick = () => {
      state.events[c.id].splice(Number(btn.dataset.delEv), 1);
      save();
      renderMemoryTab(c);
    };
  });
}

$('addPinBtn').onclick = () => {
  const c = active();
  const val = $('pinInput').value.trim();
  if (!c || !val) return;
  state.pinnedMemories[c.id] ||= [];
  state.pinnedMemories[c.id].push(val);
  $('pinInput').value = '';
  save();
  renderMemoryTab(c);
};

$('addEventBtn').onclick = () => {
  const c = active();
  const val = $('eventInput').value.trim();
  if (!c || !val) return;
  state.events[c.id] ||= [];
  state.events[c.id].push(val);
  $('eventInput').value = '';
  save();
  renderMemoryTab(c);
};

$('refreshMemory').onclick = async () => {
  const c = active();
  $('refreshMemory').disabled = true;
  await updateMemory(c, false);
  $('refreshMemory').disabled = false;
};

$('saveMemory').onclick = () => {
  const c = active();
  if (!c) return;
  state.memories[c.id] = $('memoryEditor').value;
  save();
  alert('Memória de longo prazo salva.');
};

// =========================================================
// 6. CRIAÇÃO, EDIÇÃO, GALERIA E EXPORTAÇÃO DE PERSONAGENS
// =========================================================
async function compressImage(file) {
  if (!file.type.startsWith('image/')) throw Error('Escolha um arquivo de imagem.');
  if (file.size > 12 * 1024 * 1024) throw Error('A imagem precisa ter menos de 12 MB.');
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = new Image();
  img.src = data;
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
  });
  const max = 600;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.76);
}

function setPhotoPreview(photo, name) {
  $('photoPreview').innerHTML = photo
    ? `<img src="${photo}" alt="Prévia da foto">`
    : initials(name || $('charName').value || '?');
}

function renderEditorGallery() {
  $('editorGalleryPreview').innerHTML = pendingGallery.map((img, i) => `
    <img src="${img}" alt="Galeria ${i + 1}" title="Foto ${i + 1}">
  `).join('');
}

function renderEditorParticipants(selectedIds = []) {
  const currentId = $('charId').value;
  const others = state.characters.filter(x => x.id !== currentId);
  $('editorParticipantsList').innerHTML = others.length
    ? others.map(p => `
        <label class="participant">
          <input type="checkbox" value="${esc(p.id)}" ${selectedIds.includes(p.id) ? 'checked' : ''}>
          ${avatar(p, 'avatar mini')}
          <span>${esc(p.name)}</span>
        </label>
      `).join('')
    : '<p class="muted small-note">Crie outros personagens para adicioná-los a cenas em grupo.</p>';
}

$('charChatMode').onchange = () => {
  $('multiCastSelectorBox').hidden = $('charChatMode').value !== 'multi';
};

function openEditor(c = null) {
  $('characterForm').reset();
  $('charId').value = c?.id || '';
  $('formTitle').textContent = c ? 'Editar personagem' : 'Novo personagem';
  $('deleteCharacter').hidden = !c;

  // Sugestões de categorias existentes
  const cats = getAllCategories().filter(x => !['Todos', 'Favoritos', 'Privados'].includes(x));
  $('categorySuggestions').innerHTML = cats.map(cat => `<option value="${esc(cat)}">`).join('');

  $('charName').value = c?.name || '';
  $('charCategory').value = c?.category || 'Geral';
  $('charTagline').value = c?.tagline || '';
  $('charChatMode').value = c?.chatMode || 'single';
  $('charFavorite').checked = Boolean(c?.favorite);
  $('charPrivate').checked = Boolean(c?.isPrivate);
  $('charPersonality').value = c?.personality || '';
  $('charAppearance').value = c?.appearance || '';
  $('charBackstory').value = c?.backstory || '';
  $('charSpeech').value = c?.speech || '';
  $('charFirstMessage').value = c?.firstMessage || '';
  $('charInitialScene').value = c?.initialScene || '';
  $('charRules').value = c?.rules || '';

  pendingPhoto = c?.photo || '';
  pendingGallery = Array.isArray(c?.gallery) ? [...c.gallery] : (pendingPhoto ? [pendingPhoto] : []);

  setPhotoPreview(pendingPhoto, c?.name);
  renderEditorGallery();
  $('removePhoto').hidden = !pendingPhoto;

  $('multiCastSelectorBox').hidden = $('charChatMode').value !== 'multi';
  renderEditorParticipants(c?.defaultParticipants || []);

  $('characterDialog').showModal();
}

$('charPhoto').onchange = async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    pendingPhoto = await compressImage(file);
    if (!pendingGallery.includes(pendingPhoto)) pendingGallery.unshift(pendingPhoto);
    setPhotoPreview(pendingPhoto);
    renderEditorGallery();
    $('removePhoto').hidden = false;
  } catch (err) {
    alert(err.message || 'Não foi possível abrir a imagem.');
  }
  e.target.value = '';
};

$('charGalleryInput').onchange = async e => {
  const files = [...(e.target.files || [])];
  for (const file of files) {
    try {
      const compressed = await compressImage(file);
      pendingGallery.push(compressed);
      if (!pendingPhoto) pendingPhoto = compressed;
    } catch (err) {
      alert(err.message || 'Erro ao adicionar foto à galeria.');
    }
  }
  setPhotoPreview(pendingPhoto);
  renderEditorGallery();
  $('removePhoto').hidden = !pendingPhoto;
  e.target.value = '';
};

$('removePhoto').onclick = () => {
  pendingPhoto = '';
  setPhotoPreview('');
  $('removePhoto').hidden = true;
};

$('characterForm').onsubmit = e => {
  e.preventDefault();
  const id = $('charId').value || crypto.randomUUID();
  const chatMode = $('charChatMode').value;
  const selectedOthers = [...$('editorParticipantsList').querySelectorAll('input:checked')].map(x => x.value);
  const defaultParticipants = chatMode === 'multi' ? [id, ...selectedOthers] : [id];

  const charData = {
    id,
    name: $('charName').value.trim(),
    category: $('charCategory').value.trim() || 'Geral',
    tagline: $('charTagline').value.trim(),
    chatMode,
    favorite: $('charFavorite').checked,
    isPrivate: $('charPrivate').checked,
    defaultParticipants,
    personality: $('charPersonality').value.trim(),
    appearance: $('charAppearance').value.trim(),
    backstory: $('charBackstory').value.trim(),
    speech: $('charSpeech').value.trim(),
    firstMessage: $('charFirstMessage').value.trim(),
    initialScene: $('charInitialScene').value.trim(),
    rules: $('charRules').value.trim(),
    photo: pendingPhoto,
    gallery: pendingGallery
  };

  const idx = state.characters.findIndex(x => x.id === id);
  if (idx >= 0) state.characters[idx] = charData;
  else state.characters.unshift(charData);

  if (!save()) return;
  $('characterDialog').close();
  openChat(id);
  renderHome();
};

$('deleteCharacter').onclick = () => {
  const c = active();
  if (!c || !confirm(`Excluir ${c.name} e sua conversa?`)) return;
  state.characters = state.characters.filter(x => x.id !== c.id);
  delete state.chats[c.id];
  delete state.memories[c.id];
  delete state.pinnedMemories[c.id];
  delete state.events[c.id];
  state.recentIds = state.recentIds.filter(x => x !== c.id);
  state.activeId = null;
  save();
  $('characterDialog').close();
  show('homeScreen');
  renderHome();
};

// =========================================================
// PERFIL DO PERSONAGEM, GALERIA E EXPORTAÇÃO/IMPORTAÇÃO INDIVIDUAL
// =========================================================
function renderGalleryTab(c) {
  c.gallery ||= c.photo ? [c.photo] : [];
  $('galleryGrid').innerHTML = c.gallery.length
    ? c.gallery.map((img, i) => `
        <div class="gallery-card ${c.photo === img ? 'is-main' : ''}">
          <img src="${img}" alt="Foto ${i + 1}">
          <div class="gallery-card-actions">
            <button type="button" data-set-avatar="${i}">Perfil</button>
            <button type="button" data-del-gal="${i}">Excluir</button>
          </div>
        </div>
      `).join('')
    : '<p class="muted small-note">Nenhuma foto na galeria ainda.</p>';

  $('galleryGrid').querySelectorAll('[data-set-avatar]').forEach(btn => {
    btn.onclick = () => {
      c.photo = c.gallery[Number(btn.dataset.setAvatar)];
      save();
      openProfile('gallery');
    };
  });

  $('galleryGrid').querySelectorAll('[data-del-gal]').forEach(btn => {
    btn.onclick = () => {
      const removed = c.gallery.splice(Number(btn.dataset.delGal), 1)[0];
      if (c.photo === removed) c.photo = c.gallery[0] || '';
      save();
      openProfile('gallery');
    };
  });
}

$('galleryUpload').onchange = async e => {
  const c = active();
  if (!c) return;
  const files = [...(e.target.files || [])];
  c.gallery ||= [];
  for (const f of files) {
    try {
      const img = await compressImage(f);
      c.gallery.push(img);
      if (!c.photo) c.photo = img;
    } catch (err) {
      alert(err.message);
    }
  }
  save();
  openProfile('gallery');
  e.target.value = '';
};

function openProfile(initialTab = 'details') {
  const c = active();
  if (!c) return;

  $('profileAvatar').outerHTML = avatar(c, 'avatar big').replace('<span ', '<span id="profileAvatar" ');
  $('profileName').textContent = c.name;
  $('profileTagline').textContent = c.tagline || '';
  $('profileFavBtn').textContent = c.favorite ? '★' : '☆';

  $('profileBadges').innerHTML = [
    c.category ? `<span class="mini-tag">${esc(c.category)}</span>` : '',
    c.chatMode === 'multi' ? `<span class="mini-tag multi">Múltiplos personagens</span>` : '<span class="mini-tag">Individual</span>',
    c.isPrivate ? '<span class="mini-tag">🔒 Privado</span>' : ''
  ].filter(Boolean).join('');

  $('profileDetails').innerHTML = [
    ['Personalidade detalhada', c.personality],
    ['Aparência', c.appearance],
    ['História e passado', c.backstory],
    ['Forma de falar', c.speech],
    ['Cena inicial', c.initialScene],
    ['Regras', c.rules]
  ].map(([k, v]) => `
    <div class="detail-line">
      <b>${k}</b>
      <p>${esc(v || 'Não informado')}</p>
    </div>
  `).join('');

  renderGalleryTab(c);
  renderMemoryTab(c);
  show('profileScreen');
  selectTab(initialTab);
}

$('profileFavBtn').onclick = () => {
  const c = active();
  if (!c) return;
  c.favorite = !c.favorite;
  save();
  $('profileFavBtn').textContent = c.favorite ? '★' : '☆';
};

function selectTab(t) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  $('profileDetails').hidden = t !== 'details';
  $('profileGallery').hidden = t !== 'gallery';
  $('profileMemory').hidden = t !== 'memory';
}

document.querySelectorAll('.tab').forEach(b => b.onclick = () => selectTab(b.dataset.tab));

// Exportar e importar personagem individual
$('exportSingleCharBtn').onclick = () => {
  const c = active();
  if (!c) return;
  const payload = { nexoraCharacter: true, version: 1, character: c };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${c.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-personagem.json`;
  a.click();
  URL.revokeObjectURL(url);
};

$('importCharBtn').onclick = () => $('importCharFile').click();
$('importCharFile').onchange = async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const incoming = parsed.character || (parsed.name ? parsed : null);
    if (!incoming?.name) throw Error('Arquivo de personagem inválido.');
    const newId = crypto.randomUUID();
    const cloned = {
      ...incoming,
      id: newId,
      defaultParticipants: [newId]
    };
    state.characters.unshift(cloned);
    save();
    renderHome();
    alert(`Personagem "${cloned.name}" importado com sucesso!`);
  } catch (err) {
    alert(err.message || 'Não foi possível importar o personagem.');
  }
  e.target.value = '';
};

// Exportar conversa atual
$('topExportChatBtn').onclick = () => {
  const c = active();
  if (!c) return;
  const lines = chat().map(m => {
    const who = m.role === 'user' ? (state.settings.userName || 'Você') : (m.speaker || c.name);
    const time = new Date(m.at || Date.now()).toLocaleString('pt-BR');
    return `[${time}] ${who}:
${m.text}`;
  }).join('\n\n----------------------------------------\n\n');

  const content = `NEXORA IA — CONVERSA COM ${c.name.toUpperCase()}

${lines}`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `conversa-${c.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.txt`;
  a.click();
  URL.revokeObjectURL(url);
};

// =========================================================
// PARTICIPANTES NO CHAT (MÚLTIPLOS PERSONAGENS)
// =========================================================
function renderParticipants() {
  const c = active();
  $('participantList').innerHTML = state.characters.map(p => `
    <label class="participant">
      <input type="checkbox" value="${esc(p.id)}" ${state.participants.includes(p.id) ? 'checked' : ''} ${p.id === c?.id ? 'disabled checked' : ''}>
      ${avatar(p, 'avatar mini')}
      <span>${esc(p.name)}</span>
    </label>
  `).join('');
}

$('groupBtn').onclick = () => {
  renderParticipants();
  $('groupDialog').showModal();
};

$('saveGroup').onclick = () => {
  const c = active();
  state.participants = [...$('participantList').querySelectorAll('input:checked')].map(x => x.value);
  if (c && !state.participants.includes(c.id)) state.participants.unshift(c.id);
  if (c) c.defaultParticipants = [...state.participants];
  save();
  $('groupDialog').close();
  renderChat();
};

// =========================================================
// 11. ESTATÍSTICAS
// =========================================================
function openStats() {
  const elapsed = Math.floor((Date.now() - sessionStart) / 1000);
  const totalSec = (state.stats.totalSeconds || 0) + elapsed;
  const mins = Math.max(1, Math.round(totalSec / 60));

  const chatEntries = Object.entries(state.chats).filter(([, arr]) => Array.isArray(arr) && arr.length > 0);
  const totalChats = chatEntries.length;
  const totalMessages = chatEntries.reduce((acc, [, arr]) => acc + arr.length, 0);

  $('statsGrid').innerHTML = `
    <div class="stat-card"><strong>${totalChats}</strong><span>Conversas ativas</span></div>
    <div class="stat-card"><strong>${totalMessages}</strong><span>Total de mensagens</span></div>
    <div class="stat-card"><strong>${state.characters.length}</strong><span>Personagens criados</span></div>
    <div class="stat-card"><strong>${mins} min</strong><span>Tempo de utilização</span></div>
  `;

  const ranking = state.characters
    .map(c => ({ name: c.name, count: (state.chats[c.id] || []).length }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  $('topCharsList').innerHTML = ranking.length
    ? ranking.map((item, idx) => `
        <div class="top-char-row">
          <span>#${idx + 1} · <b>${esc(item.name)}</b></span>
          <span class="muted">${item.count} mensagens</span>
        </div>
      `).join('')
    : '<p class="muted small-note">Nenhuma conversa registrada ainda.</p>';

  show('statsScreen');
}

setInterval(() => {
  state.stats.totalSeconds = (state.stats.totalSeconds || 0) + 15;
  sessionStart = Date.now();
  save();
}, 15000);

// =========================================================
// 3. PERSONALIZAÇÃO DO CHAT, TEMAS E PAPEL DE PAREDE
// =========================================================
function applyThemeAndVisuals() {
  const s = state.settings;
  const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  const effectiveTheme = s.theme === 'auto' ? (prefersLight ? 'light' : 'dark') : s.theme;
  document.documentElement.setAttribute('data-theme', effectiveTheme);

  const color = colors[s.color] || colors.purple;
  document.documentElement.style.setProperty('--accent', color);
  document.documentElement.style.setProperty('--accent-soft', color + '33');

  const size = Math.max(12, Math.min(22, Number(s.fontSize) || 15));
  document.documentElement.style.setProperty('--message-size', size + 'px');
  document.documentElement.style.setProperty('--message-font', s.fontFamily || 'Inter, system-ui, sans-serif');

  const gap = Math.max(8, Math.min(28, Number(s.paragraphSpacing) || 14));
  document.documentElement.style.setProperty('--paragraph-gap', gap + 'px');

  if (s.customWallpaper) {
    document.documentElement.style.setProperty('--chat-wallpaper', `url("${s.customWallpaper}")`);
  } else {
    const wp = wallpapers.find(w => w.id === s.wallpaper) || wallpapers[0];
    document.documentElement.style.setProperty('--chat-wallpaper', wp.css);
  }

  // Sincroniza controles da tela de ajustes
  document.querySelectorAll('#themeSegmented button').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === s.theme);
  });
  document.querySelectorAll('#swatches button').forEach(b => {
    b.classList.toggle('selected', b.dataset.color === s.color);
  });
  document.querySelectorAll('#wallpaperGrid .wp-btn').forEach(b => {
    b.classList.toggle('active', !s.customWallpaper && b.dataset.wp === s.wallpaper);
  });

  $('userNameInput').value = s.userName || 'Você';
  $('fontFamilySelect').value = s.fontFamily;
  $('bubbleStyleSelect').value = s.bubbleStyle;
  $('fontSize').value = size;
  $('fontSizeValue').textContent = `${size} px`;
  $('paragraphSpacing').value = gap;
  $('spacingValue').textContent = `${gap} px`;
  $('showTimestamps').checked = Boolean(s.showTimestamps);
  $('showNames').checked = Boolean(s.showNames);
  $('autoScroll').checked = Boolean(s.autoScroll);
  $('responseLengthSelect').value = s.responseLength || 'balanced';
  $('customInstructionsInput').value = s.customInstructions || '';
}

function initSettingsUI() {
  $('swatches').innerHTML = Object.entries(colors).map(([k, v]) => `
    <button type="button" data-color="${k}" style="--swatch:${v}" aria-label="${k}"></button>
  `).join('');

  $('swatches').onclick = e => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    state.settings.color = b.dataset.color;
    applyThemeAndVisuals();
    save();
  };

  $('themeSegmented').onclick = e => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    state.settings.theme = b.dataset.theme;
    applyThemeAndVisuals();
    save();
  };

  $('wallpaperGrid').innerHTML = wallpapers.map(w => `
    <button type="button" class="wp-btn" data-wp="${w.id}">${w.label}</button>
  `).join('');

  $('wallpaperGrid').onclick = e => {
    const b = e.target.closest('[data-wp]');
    if (!b) return;
    state.settings.wallpaper = b.dataset.wp;
    state.settings.customWallpaper = '';
    applyThemeAndVisuals();
    save();
  };

  $('wallpaperUpload').onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      state.settings.customWallpaper = await compressImage(file);
      applyThemeAndVisuals();
      save();
    } catch (err) {
      alert(err.message);
    }
    e.target.value = '';
  };

  $('clearWallpaperBtn').onclick = () => {
    state.settings.customWallpaper = '';
    state.settings.wallpaper = 'none';
    applyThemeAndVisuals();
    save();
  };

  $('userNameInput').oninput = e => {
    state.settings.userName = e.target.value.trim() || 'Você';
    save();
  };

  $('fontFamilySelect').onchange = e => {
    state.settings.fontFamily = e.target.value;
    applyThemeAndVisuals();
    save();
  };

  $('bubbleStyleSelect').onchange = e => {
    state.settings.bubbleStyle = e.target.value;
    save();
  };

  $('fontSize').oninput = e => {
    state.settings.fontSize = Number(e.target.value);
    applyThemeAndVisuals();
    save();
  };

  $('paragraphSpacing').oninput = e => {
    state.settings.paragraphSpacing = Number(e.target.value);
    applyThemeAndVisuals();
    save();
  };

  $('showTimestamps').onchange = e => {
    state.settings.showTimestamps = e.target.checked;
    save();
  };

  $('showNames').onchange = e => {
    state.settings.showNames = e.target.checked;
    save();
  };

  $('autoScroll').onchange = e => {
    state.settings.autoScroll = e.target.checked;
    save();
  };

  $('responseLengthSelect').onchange = e => {
    state.settings.responseLength = e.target.value;
    save();
  };

  $('customInstructionsInput').oninput = e => {
    state.settings.customInstructions = e.target.value;
    save();
  };
}

// =========================================================
// NAVEGAÇÃO E EVENTOS GLOBAIS
// =========================================================
$('newBtn').onclick = $('firstCreate').onclick = () => openEditor();
$('closeCharacter').onclick = () => $('characterDialog').close();
$('editBtn').onclick = () => openEditor(active());
$('profileBtn').onclick = () => openProfile('details');
$('memoryQuickBtn').onclick = () => openProfile('memory');

$('profileBack').onclick = () => {
  renderChat();
  show('chatScreen');
};

$('backBtn').onclick = () => {
  if (!$('chatScreen').hidden) {
    show('homeScreen');
    renderHome();
  } else if (!$('profileScreen').hidden) {
    renderChat();
    show('chatScreen');
  } else {
    show('homeScreen');
    renderHome();
  }
};

$('navChats').onclick = () => {
  state.homeTab = 'chats';
  show('homeScreen');
  renderHome();
};

$('navCharacters').onclick = () => {
  state.homeTab = 'characters';
  show('homeScreen');
  renderHome();
};

$('navSettings').onclick = $('settingsBtn').onclick = () => {
  applyThemeAndVisuals();
  show('settingsScreen');
};

$('settingsBack').onclick = () => {
  show('homeScreen');
  renderHome();
};

$('topStatsBtn').onclick = openStats;
$('statsBack').onclick = () => {
  show('homeScreen');
  renderHome();
};

$('closeGroup').onclick = () => $('groupDialog').close();
$('chatForm').onsubmit = send;
$('messageInput').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('chatForm').requestSubmit();
  }
};
$('messageInput').oninput = e => {
  e.target.style.height = 'auto';
  e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
};
$('searchInput').oninput = renderHome;

$('exportData').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nexora-ia-backup-completo.json';
  a.click();
  URL.revokeObjectURL(url);
};

$('importData').onchange = async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.characters) || !imported.chats) {
      throw Error('Esse arquivo não parece ser um backup válido do NEXORA IA.');
    }
    if (!confirm('Importar backup? Os dados atuais deste navegador serão substituídos.')) return;
    state = {
      ...state,
      ...imported,
      settings: { ...defaultSettings, ...(imported.settings || {}) }
    };
    save();
    applyThemeAndVisuals();
    renderHome();
    alert('Backup importado com sucesso.');
  } catch (err) {
    alert(err.message || 'Não foi possível importar o backup.');
  }
  e.target.value = '';
};

if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (state.settings.theme === 'auto') applyThemeAndVisuals();
  });
}

// Inicialização imediata
initSettingsUI();
applyThemeAndVisuals();
show('homeScreen');
renderHome();
