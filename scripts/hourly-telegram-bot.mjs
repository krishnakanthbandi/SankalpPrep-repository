#!/usr/bin/env node
/**
 * SankalpPrep — Standalone Hourly Telegram Study Bot (Zero npm dependencies, Node 20+)
 * Runs 24/7 in a PRIVATE GitHub Actions repo even when your laptop is completely OFF.
 */

const DEFAULT_SUBJECTS = [
  'Building Materials & Construction',
  'Strength of Materials',
  'Concrete Technology',
  'Surveying',
  'Soil Mechanics & Geotechnical Engineering',
  'Fluid Mechanics & Hydraulics',
  'Structural Analysis',
  'RCC Design (IS 456)',
  'Steel Structures (IS 800)',
  'Transportation & Highway Engineering',
  'Environmental Engineering',
  'Hydrology & Irrigation Engineering',
  'Estimation, Costing & Valuation',
  'Construction Planning & Management',
  'Telangana History & Geography',
  'Indian Polity & Constitution',
  'Quantitative Aptitude & Reasoning',
  'General Science & Current Affairs',
];

function getIstClock(now = new Date()) {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const d = new Date(istMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hr12 = hour % 12 === 0 ? 12 : hour % 12;
  return {
    dateKey: `${year}-${month}-${day}`,
    hour,
    minute,
    label: `${String(hr12).padStart(2, '0')}:00 ${period} IST`,
  };
}

function getSlotPosition(hour24, startHour, totalHours) {
  const offset = ((hour24 - startHour) % 24 + 24) % 24;
  return offset < totalHours ? offset + 1 : null;
}

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function extractTextFromInteraction(payload) {
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (s?.type === 'model_output' && Array.isArray(s.content)) {
      const joined = s.content
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('')
        .trim();
      if (joined) return joined;
    }
  }
  const outputs = Array.isArray(payload?.outputs) ? payload.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    const o = outputs[i];
    if (typeof o?.text === 'string' && o.text.trim()) return o.text.trim();
    if (Array.isArray(o?.content)) {
      const joined = o.content
        .map((c) => (typeof c?.text === 'string' ? c.text : ''))
        .join('')
        .trim();
      if (joined) return joined;
    }
  }
  return '';
}

function extractJsonObject(raw) {
  const clean = String(raw || '').trim();
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(clean.slice(start, end + 1));
    }
    throw new Error('Could not parse JSON capsule from Gemini output.');
  }
}

async function generateStudyCapsule({ apiKey, examName, subject, slotNum, totalHours }) {
  const prompt = [
    `You are an expert competitive exam mentor for "${examName}".`,
    `Create Hour ${slotNum}/${totalHours} quick revision capsule for subject: "${subject}".`,
    'Pick ONE high-yield exam topic (verify every formula, IS code limit, definition, and date accurately!).',
    'Return ONLY a valid JSON object matching this exact structure (no markdown fences):',
    '{',
    '  "topicTitle": "Short clear topic title (4-8 words)",',
    '  "keyPoints": [',
    '    "6 concise factual exam points (exact numbers/formulas/IS codes where applicable; point 6 is a Common Exam Trap)"',
    '  ],',
    '  "mcqs": [',
    '    {',
    '      "question": "Crisp exam-style MCQ (under 240 chars)",',
    '      "options": ["Option A (under 90 chars)", "Option B", "Option C", "Option D"],',
    '      "correctIndex": 0,',
    '      "difficulty": "Easy",',
    '      "explanation": "Short clear 1-sentence reason (under 180 chars)"',
    '    }',
    '  ],',
    '  "memoryHook": "One memorable short trick or mnemonic"',
    '}',
    'Requirements:',
    '- EXACTLY 6 keyPoints (double-check factual correctness!).',
    '- EXACTLY 2 mcqs (1 Easy, 1 Moderate), each with 4 distinct options under 90 chars.',
    '- Double-check correctIndex (0=A, 1=B, 2=C, 3=D) matches the exact true option.',
  ].join('\n');

  const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      generation_config: {
        temperature: 0.35,
        thinking_level: 'medium',
      },
    }),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}: ${bodyText.slice(0, 300)}`);
  }

  const parsed = extractJsonObject(extractTextFromInteraction(JSON.parse(bodyText)));
  const keyPoints = Array.isArray(parsed.keyPoints)
    ? parsed.keyPoints.map((p) => String(p).trim()).filter(Boolean).slice(0, 6)
    : [];
  const mcqs = Array.isArray(parsed.mcqs)
    ? parsed.mcqs
        .filter((m) => m && m.question && Array.isArray(m.options) && m.options.length === 4)
        .slice(0, 2)
        .map((m) => ({
          question: String(m.question).trim(),
          options: m.options.map((o) => String(o).trim()),
          correctIndex: Math.min(3, Math.max(0, Number(m.correctIndex) || 0)),
          difficulty: m.difficulty === 'Moderate' || m.difficulty === 'Difficult' ? m.difficulty : 'Easy',
          explanation: String(m.explanation || '').trim(),
        }))
    : [];

  if (keyPoints.length < 5 || mcqs.length < 2) {
    throw new Error(`Incomplete capsule returned (points=${keyPoints.length}, mcqs=${mcqs.length}).`);
  }

  return {
    topicTitle: String(parsed.topicTitle || subject).trim(),
    keyPoints,
    mcqs,
    memoryHook: String(parsed.memoryHook || '').trim(),
  };
}

async function telegramCall(botToken, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram ${method} failed: ${data.description || res.status}`);
  }
  return data;
}

async function main() {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  const examName = process.env.EXAM_NAME?.trim() || 'TGPSC AEE / SSC JE Civil';
  const startHourIst = Number.isFinite(Number(process.env.START_HOUR_IST))
    ? ((Math.round(Number(process.env.START_HOUR_IST)) % 24) + 24) % 24
    : 5;
  const hoursPerDay = Number.isFinite(Number(process.env.HOURS_PER_DAY))
    ? Math.max(1, Math.min(18, Math.round(Number(process.env.HOURS_PER_DAY))))
    : 18;
  const forceSend = process.env.FORCE_SEND === '1' || process.env.FORCE_SEND === 'true';
  const dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';

  if (!geminiKey) throw new Error('Missing GEMINI_API_KEY secret.');
  if (!dryRun && (!botToken || !chatId)) throw new Error('Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID secret.');

  const ist = getIstClock();
  const slotPos = getSlotPosition(ist.hour, startHourIst, hoursPerDay);
  if (!slotPos && !forceSend && !dryRun) {
    console.log(`Outside active IST window (${ist.label}). Skipping.`);
    return;
  }

  const effectiveSlot = slotPos ?? 1;
  const customSubjects = (process.env.SUBJECTS_CSV || '').split(',').map((s) => s.trim()).filter(Boolean);
  const subjects = customSubjects.length > 0 ? customSubjects : DEFAULT_SUBJECTS;
  const subject = subjects[(effectiveSlot - 1) % subjects.length];

  console.log(`Generating Hour ${effectiveSlot}/${hoursPerDay} (${ist.label}) — ${subject}...`);
  const cap = await generateStudyCapsule({
    apiKey: geminiKey,
    examName,
    subject,
    slotNum: effectiveSlot,
    totalHours: hoursPerDay,
  });

  const htmlMessage = [
    `<b>SankalpPrep · Hour ${effectiveSlot}/${hoursPerDay}</b> (${escapeHtml(ist.label)})`,
    `<b>${escapeHtml(subject)}</b>`,
    `<i>${escapeHtml(cap.topicTitle)}</i>`,
    '',
    '<b>Top Exam Points:</b>',
    ...cap.keyPoints.map((pt, i) => `${i + 1}. ${escapeHtml(pt)}`),
    '',
    cap.memoryHook ? `<b>Memory Hook:</b> ${escapeHtml(cap.memoryHook)}` : '',
    '',
    '<i>AI-generated practice capsule · Tap the 2 quiz polls below!</i>',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  if (dryRun) {
    console.log(htmlMessage);
    console.log(`DRY RUN OK: ${cap.keyPoints.length} points, ${cap.mcqs.length} quiz polls ready.`);
    return;
  }

  await telegramCall(botToken, 'sendMessage', {
    chat_id: chatId,
    text: htmlMessage,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });

  for (let i = 0; i < cap.mcqs.length; i++) {
    const m = cap.mcqs[i];
    const pollFits = m.question.length <= 280 && m.options.every((o) => o.length >= 1 && o.length <= 100);
    if (pollFits) {
      await telegramCall(botToken, 'sendPoll', {
        chat_id: chatId,
        question: `Q${i + 1} [${m.difficulty}]: ${m.question}`.slice(0, 300),
        options: m.options,
        type: 'quiz',
        correct_option_id: m.correctIndex,
        explanation: m.explanation.slice(0, 200),
        is_anonymous: true,
      });
    } else {
      const letters = ['A', 'B', 'C', 'D'];
      await telegramCall(botToken, 'sendMessage', {
        chat_id: chatId,
        text: [
          `<b>Q${i + 1} [${escapeHtml(m.difficulty)}]:</b> ${escapeHtml(m.question)}`,
          ...m.options.map((o, j) => `${letters[j]}) ${escapeHtml(o)}`),
          '',
          `<tg-spoiler>Answer: <b>${letters[m.correctIndex]}</b> — ${escapeHtml(m.explanation)}</tg-spoiler>`,
        ].join('\n'),
        parse_mode: 'HTML',
      });
    }
  }

  console.log(`Sent Hour ${effectiveSlot}/${hoursPerDay} (${cap.topicTitle}) + ${cap.mcqs.length} quiz polls to Telegram.`);
}

main().catch((err) => {
  console.error('Hourly Telegram Bot failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
