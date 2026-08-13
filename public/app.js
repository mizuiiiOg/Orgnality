/* ---------------- Supabase setup ---------------- */
let sb = null;
let currentUser = null;

function initSupabase() {
  if (!window.SUPABASE_URL || window.SUPABASE_URL.includes('YOUR_') ||
      !window.SUPABASE_ANON_KEY || window.SUPABASE_ANON_KEY.includes('YOUR_')) {
    return false;
  }
  sb = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  return true;
}

/* ---------------- Toast ---------------- */
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4500);
}

/* ---------------- Navigation ---------------- */
let currentChatBotId = null;

function goTo(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(pageId).classList.add('active');
}

/* ---------------- Bot storage (Supabase, per-user) ---------------- */
function rowToBot(row) {
  return {
    id: row.id,
    name: row.name,
    personality: row.personality,
    pfp: row.pfp,
    voiceSamplePath: row.voice_sample_path,
    hasVoice: !!row.voice_sample_path,
    messages: row.messages || []
  };
}

async function getBots() {
  if (!sb || !currentUser) return [];
  const { data, error } = await sb
    .from('bots')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: true });
  if (error) {
    toast('Could not load bots: ' + error.message);
    return [];
  }
  return data.map(rowToBot);
}

async function getBot(id) {
  if (!sb || !currentUser) return null;
  const { data, error } = await sb
    .from('bots')
    .select('*')
    .eq('id', id)
    .eq('user_id', currentUser.id)
    .single();
  if (error) return null;
  return rowToBot(data);
}

async function upsertBot(bot) {
  if (!sb || !currentUser) return;
  const { error } = await sb.from('bots').upsert({
    id: bot.id,
    user_id: currentUser.id,
    name: bot.name,
    personality: bot.personality,
    pfp: bot.pfp,
    voice_sample_path: bot.voiceSamplePath || null,
    messages: bot.messages
  });
  if (error) toast('Could not save bot: ' + error.message);
}

async function deleteBotRow(id) {
  if (!sb || !currentUser) return;
  const { error } = await sb.from('bots').delete().eq('id', id).eq('user_id', currentUser.id);
  if (error) toast('Could not delete bot: ' + error.message);
}

/* ---------------- Voice sample upload (Supabase Storage) ---------------- */
const MAX_VOICE_BYTES = 20 * 1024 * 1024; // 20MB

function isValidVoiceFile(file) {
  return file.type.startsWith('audio/') || file.type.startsWith('video/');
}

async function uploadVoiceSample(botId, file) {
  if (!sb || !currentUser) return null;
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const path = `${currentUser.id}/${botId}.${ext}`;

  const { error } = await sb.storage
    .from('voice-samples')
    .upload(path, file, { upsert: true, contentType: file.type });

  if (error) {
    toast('Voice upload failed: ' + error.message);
    return null;
  }
  return path;
}

/* ---------------- Auth ---------------- */
let authMode = 'signin';

function setAuthMode(mode) {
  authMode = mode;
  document.getElementById('auth-tab-signin').classList.toggle('active', mode === 'signin');
  document.getElementById('auth-tab-signup').classList.toggle('active', mode === 'signup');
  document.getElementById('auth-submit-btn').textContent = mode === 'signin' ? 'Sign in' : 'Create account';
  document.getElementById('auth-status').textContent = '';
}

async function onAuthReady(user) {
  currentUser = user;
  document.getElementById('auth-status').textContent = '';
  await renderBotList();
  goTo('page-main');
}

document.getElementById('auth-tab-signin').addEventListener('click', () => setAuthMode('signin'));
document.getElementById('auth-tab-signup').addEventListener('click', () => setAuthMode('signup'));
document.getElementById('auth-back-btn').addEventListener('click', () => goTo('page-welcome'));

document.getElementById('auth-submit-btn').addEventListener('click', async () => {
  if (!sb) return toast('Supabase is not configured yet — fill in config.js first.');

  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  if (!email || !password) return toast('Enter an email and password.');

  const statusEl = document.getElementById('auth-status');
  statusEl.textContent = 'Working...';

  if (authMode === 'signup') {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) { statusEl.textContent = ''; return toast(error.message); }
    if (!data.session) {
      statusEl.textContent = 'Check your email to confirm your account, then sign in.';
      return;
    }
    onAuthReady(data.session.user);
  } else {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) { statusEl.textContent = ''; return toast(error.message); }
    onAuthReady(data.session.user);
  }
});

document.getElementById('auth-google-btn').addEventListener('click', async () => {
  if (!sb) return toast('Supabase is not configured yet — fill in config.js first.');
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin }
  });
  if (error) toast(error.message);
});

document.getElementById('sign-out-btn').addEventListener('click', async () => {
  if (sb) await sb.auth.signOut();
  currentUser = null;
  goTo('page-welcome');
});

document.getElementById('enter-btn').addEventListener('click', async () => {
  if (!sb) return toast('Supabase is not configured yet — fill in config.js, run setup.sql, then redeploy.');
  if (currentUser) {
    await renderBotList();
    goTo('page-main');
  } else {
    goTo('page-auth');
  }
});

/* ---------------- Main page: bot list ---------------- */
async function renderBotList() {
  const bots = await getBots();
  const scroll = document.getElementById('bots-scroll');
  const empty = document.getElementById('bots-empty');
  scroll.innerHTML = '';

  if (bots.length === 0) {
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  bots.forEach(bot => {
    const card = document.createElement('div');
    card.className = 'bot-card';
    card.innerHTML = `
      <div class="bot-avatar ${bot.hasVoice ? 'has-voice' : ''}" style="${bot.pfp ? `background-image:url('${bot.pfp}')` : ''}">
        ${bot.pfp ? '' : initialsSvg()}
      </div>
      <div class="bot-card-info">
        <div class="bot-card-name">${escapeHtml(bot.name)}</div>
        <div class="bot-card-sub">${bot.hasVoice ? 'Voice enabled' : 'Text only'}</div>
      </div>
    `;
    card.addEventListener('click', () => openChat(bot.id));
    scroll.appendChild(card);
  });
}
function initialsSvg() {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6M12 12a4 4 0 100-8 4 4 0 000 8z" stroke="currentColor" stroke-width="1.6"/></svg>`;
}
function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

document.getElementById('add-bot-btn').addEventListener('click', () => {
  resetCreateForm();
  goTo('page-create');
});
document.getElementById('create-back-btn').addEventListener('click', () => goTo('page-main'));
document.getElementById('chat-back-btn').addEventListener('click', async () => {
  await renderBotList();
  goTo('page-main');
});

/* ---------------- Create bot page ---------------- */
let pendingAvatarDataUrl = null;
let pendingVoiceFile = null;

function resetCreateForm() {
  pendingAvatarDataUrl = null;
  pendingVoiceFile = null;
  document.getElementById('bot-name').value = '';
  document.getElementById('bot-personality').value = '';
  document.getElementById('voice-filename').textContent = '';
  const voicePreview = document.getElementById('voice-preview');
  voicePreview.style.display = 'none';
  voicePreview.src = '';
  const preview = document.getElementById('avatar-preview');
  preview.style.backgroundImage = '';
  preview.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6M12 12a4 4 0 100-8 4 4 0 000 8z" stroke="currentColor" stroke-width="1.6"/></svg>`;
}

document.getElementById('choose-image-btn').addEventListener('click', () => {
  document.getElementById('avatar-input').click();
});
document.getElementById('avatar-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pendingAvatarDataUrl = reader.result;
    const preview = document.getElementById('avatar-preview');
    preview.style.backgroundImage = `url('${pendingAvatarDataUrl}')`;
    preview.innerHTML = '';
  };
  reader.readAsDataURL(file);
});

document.getElementById('choose-voice-btn').addEventListener('click', () => {
  document.getElementById('voice-input').click();
});
document.getElementById('voice-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (!isValidVoiceFile(file)) {
    toast('Please choose an audio or video file — not an image or document.');
    e.target.value = '';
    return;
  }
  if (file.size > MAX_VOICE_BYTES) {
    toast('That file is over 20MB — pick a shorter clip.');
    e.target.value = '';
    return;
  }

  pendingVoiceFile = file;
  document.getElementById('voice-filename').textContent = `Selected: ${file.name}`;
  const preview = document.getElementById('voice-preview');
  preview.src = URL.createObjectURL(file);
  preview.style.display = 'block';
});

document.getElementById('create-btn').addEventListener('click', async () => {
  const name = document.getElementById('bot-name').value.trim();
  const personality = document.getElementById('bot-personality').value.trim();

  if (!name) return toast('Give your bot a name.');
  if (!personality) return toast('Describe a personality for your bot.');

  const bot = {
    id: 'bot_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name,
    personality,
    pfp: pendingAvatarDataUrl,
    voiceSamplePath: null,
    hasVoice: false,
    messages: []
  };

  if (pendingVoiceFile) {
    const path = await uploadVoiceSample(bot.id, pendingVoiceFile);
    if (path) {
      bot.voiceSamplePath = path;
      bot.hasVoice = true;
    }
  }

  await upsertBot(bot);
  toast('Bot created.');
  await renderBotList();
  goTo('page-main');
});

/* ---------------- Chat page ---------------- */
async function openChat(botId) {
  const bot = await getBot(botId);
  if (!bot) return toast('Could not load that bot.');
  currentChatBotId = botId;

  document.getElementById('chat-bot-name').textContent = bot.name;
  const avatarEl = document.getElementById('chat-bot-avatar');
  avatarEl.style.backgroundImage = bot.pfp ? `url('${bot.pfp}')` : '';

  renderMessages(bot);
  goTo('page-chat');
  document.getElementById('chat-input').focus();
}

function renderMessages(bot) {
  const container = document.getElementById('chat-messages');
  container.innerHTML = '';
  bot.messages.forEach(m => appendMessageBubble(m.role, m.text));
  container.scrollTop = container.scrollHeight;
}

function appendMessageBubble(role, text) {
  const container = document.getElementById('chat-messages');
  const bubble = document.createElement('div');
  bubble.className = `msg ${role === 'user' ? 'user' : 'bot'}`;
  bubble.textContent = text;
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
  return bubble;
}

function showTyping() {
  const container = document.getElementById('chat-messages');
  const bubble = document.createElement('div');
  bubble.className = 'msg bot typing';
  bubble.id = 'typing-indicator';
  bubble.innerHTML = '<span></span><span></span><span></span>';
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
}
function hideTyping() {
  const el = document.getElementById('typing-indicator');
  if (el) el.remove();
}

/**
 * Reads a fetch Response safely: never assumes the body is valid JSON.
 * This is what lets us show the REAL error instead of a generic
 * "connection error" message.
 */
async function readJsonSafely(res) {
  const raw = await res.text();
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return { ok: false, raw };
  }
}

async function sendMessage() {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text || !currentChatBotId) return;

  const bot = await getBot(currentChatBotId);
  if (!bot) return toast('Could not load this bot.');

  input.value = '';
  appendMessageBubble('user', text);
  bot.messages.push({ role: 'user', text });
  await upsertBot(bot);

  showTyping();

  let res;
  try {
    const history = bot.messages.slice(-20).map(m => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text
    }));
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personality: bot.personality, messages: history })
    });
  } catch (networkErr) {
    hideTyping();
    toast('Network error: the browser could not reach /api/chat at all. Check your internet connection.');
    console.error('Fetch to /api/chat failed:', networkErr);
    return;
  }

  const parsed = await readJsonSafely(res);
  hideTyping();

  if (!parsed.ok) {
    console.error('Non-JSON response from /api/chat (status ' + res.status + '):', parsed.raw.slice(0, 500));
    toast(`Server returned an invalid response (status ${res.status}). The /api/chat function likely crashed — check Vercel → Deployments → Logs.`);
    return;
  }

  if (!res.ok) {
    toast(`AI error (${res.status}): ${parsed.data.error || 'Unknown error'}`);
    return;
  }

  const reply = parsed.data.reply || '...';
  const emotion = parsed.data.emotion || 'neutral';
  appendMessageBubble('bot', reply);
  bot.messages.push({ role: 'bot', text: reply });
  await upsertBot(bot);

  if (bot.hasVoice) speak(reply, emotion);
}

/**
 * Free, built-in voice — uses the browser's own speech engine.
 * No external API, no key, no cost. Quality/voice depends on the
 * browser and OS (Chrome desktop sounds different from Chrome on iOS, etc).
 *
 * "Emotion" here is simulated by shifting pitch/rate/volume based on a tag
 * the AI attaches to its own reply — not true emotional voice acting
 * (that needs a paid neural TTS model), but it gives real expressiveness for free.
 */
const EMOTION_PRESETS = {
  happy:     { pitch: 1.25, rate: 1.12, volume: 1 },
  excited:   { pitch: 1.35, rate: 1.28, volume: 1 },
  sad:       { pitch: 0.75, rate: 0.85, volume: 0.85 },
  angry:     { pitch: 1.1,  rate: 1.2,  volume: 1 },
  calm:      { pitch: 0.95, rate: 0.9,  volume: 0.9 },
  surprised: { pitch: 1.4,  rate: 1.1,  volume: 1 },
  neutral:   { pitch: 1,    rate: 1,    volume: 1 }
};

function speak(text, emotion) {
  if (!('speechSynthesis' in window)) {
    toast('Voice is not supported in this browser.');
    return;
  }
  const preset = EMOTION_PRESETS[emotion] || EMOTION_PRESETS.neutral;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.pitch = preset.pitch;
  utter.rate = preset.rate;
  utter.volume = preset.volume;
  window.speechSynthesis.speak(utter);
}

document.getElementById('chat-send-btn').addEventListener('click', sendMessage);
document.getElementById('chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendMessage();
});

/* ---------------- Settings modal ---------------- */
let pendingSettingsAvatarDataUrl = null;
let pendingSettingsVoiceFile = null;
let settingsKeepExistingVoice = true;

document.getElementById('chat-settings-btn').addEventListener('click', async () => {
  const bot = await getBot(currentChatBotId);
  if (!bot) return;
  pendingSettingsAvatarDataUrl = bot.pfp;
  pendingSettingsVoiceFile = null;
  settingsKeepExistingVoice = true;

  const preview = document.getElementById('settings-avatar-preview');
  preview.style.backgroundImage = bot.pfp ? `url('${bot.pfp}')` : '';
  preview.innerHTML = bot.pfp ? '' : initialsSvg();

  document.getElementById('settings-voice-filename').textContent =
    bot.hasVoice ? 'Voice sample uploaded — choose a new file to replace it.' : 'No voice sample yet.';

  document.getElementById('settings-modal').classList.add('active');
});

document.getElementById('settings-close-btn').addEventListener('click', () => {
  document.getElementById('settings-modal').classList.remove('active');
});

document.getElementById('settings-choose-image-btn').addEventListener('click', () => {
  document.getElementById('settings-avatar-input').click();
});
document.getElementById('settings-avatar-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    pendingSettingsAvatarDataUrl = reader.result;
    const preview = document.getElementById('settings-avatar-preview');
    preview.style.backgroundImage = `url('${pendingSettingsAvatarDataUrl}')`;
    preview.innerHTML = '';
  };
  reader.readAsDataURL(file);
});

document.getElementById('settings-choose-voice-btn').addEventListener('click', () => {
  document.getElementById('settings-voice-input').click();
});
document.getElementById('settings-voice-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (!isValidVoiceFile(file)) {
    toast('Please choose an audio or video file — not an image or document.');
    e.target.value = '';
    return;
  }
  if (file.size > MAX_VOICE_BYTES) {
    toast('That file is over 20MB — pick a shorter clip.');
    e.target.value = '';
    return;
  }

  pendingSettingsVoiceFile = file;
  settingsKeepExistingVoice = false;
  document.getElementById('settings-voice-filename').textContent = `Selected: ${file.name}`;
});

document.getElementById('settings-save-btn').addEventListener('click', async () => {
  const bot = await getBot(currentChatBotId);
  if (!bot) return;

  bot.pfp = pendingSettingsAvatarDataUrl;

  if (pendingSettingsVoiceFile) {
    const path = await uploadVoiceSample(bot.id, pendingSettingsVoiceFile);
    if (path) {
      bot.voiceSamplePath = path;
      bot.hasVoice = true;
    }
  } else if (settingsKeepExistingVoice) {
    // leave voiceSamplePath / hasVoice untouched
  }

  await upsertBot(bot);
  document.getElementById('settings-modal').classList.remove('active');
  await openChat(bot.id);
  toast('Settings saved.');
});

document.getElementById('settings-delete-btn').addEventListener('click', async () => {
  if (!currentChatBotId) return;
  await deleteBotRow(currentChatBotId);
  document.getElementById('settings-modal').classList.remove('active');
  await renderBotList();
  goTo('page-main');
  toast('Bot deleted.');
});

/* ---------------- Boot ---------------- */
window.addEventListener('DOMContentLoaded', async () => {
  const configured = initSupabase();
  if (!configured) {
    toast('Supabase is not configured yet — fill in public/config.js, run setup.sql, then redeploy.');
    return;
  }

  const { data: { session } } = await sb.auth.getSession();
  if (session) {
    currentUser = session.user;
    await renderBotList();
    goTo('page-main');
  }

  sb.auth.onAuthStateChange(async (_event, newSession) => {
    if (newSession && !currentUser) {
      currentUser = newSession.user;
      await renderBotList();
      goTo('page-main');
    } else if (!newSession) {
      currentUser = null;
    }
  });
});
