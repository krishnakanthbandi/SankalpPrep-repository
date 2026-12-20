// SankalpPrep hourly Telegram study alerts.
// Zero npm dependencies: uses the fetch API built into Node.js 20.

const {
  GEMINI_API_KEY,
  TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID,
  EXAM_NAME = 'TGPSC AEE / SSC JE Civil',
  START_HOUR_IST = '5',
  HOURS_PER_DAY = '18',
  FORCE_SEND = '0',
} = process.env;

for (const [name, value] of Object.entries({
  GEMINI_API_KEY,
  TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID,
})) {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
}

const TOPICS = [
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

function istNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function cleanText(value, maxLength) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1).trim()}…`;
}

async function fetchJson(url, options, label) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, options);
      const body = await response.json().catch(() => ({}));
      if (response.ok) return body;

      const detail =
        body?.error?.message || body?.description || response.statusText || 'Unknown error';
      lastError = new Error(`${label} failed (${response.status}): ${detail}`);
      if (response.status !== 429 && response.status < 500) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
  throw lastError;
}

function extractGeminiText(data) {
  const fromSteps = (data?.steps ?? [])
    .filter((step) => step?.type === 'model_output')
    .flatMap((step) => step?.content ?? [])
    .filter((block) => block?.type === 'text' && typeof block?.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim();
  return fromSteps || String(data?.output_text ?? '').trim();
}

function parseStudyJson(text) {
  const withoutFences = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = withoutFences.indexOf('{');
  const end = withoutFences.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('Gemini did not return a JSON object.');
  return JSON.parse(withoutFences.slice(start, end + 1));
}

function validateStudy(study) {
  if (!study || typeof study !== 'object') throw new Error('Gemini returned invalid study data.');
  if (!Array.isArray(study.points) || study.points.length !== 6) {
    throw new Error('Gemini must return exactly 6 study points.');
  }
  if (!Array.isArray(study.quizzes) || study.quizzes.length !== 2) {
    throw new Error('Gemini must return exactly 2 quizzes.');
  }
  for (const quiz of study.quizzes) {
    if (!quiz?.question || !Array.isArray(quiz.options) || quiz.options.length !== 4) {
      throw new Error('Each quiz must have a question and exactly 4 options.');
    }
    if (!Number.isInteger(quiz.correct_option_id) || quiz.correct_option_id < 0 || quiz.correct_option_id > 3) {
      throw new Error('Each quiz must have correct_option_id between 0 and 3.');
    }
    if (!quiz.explanation) throw new Error('Each quiz must have an explanation.');
  }
  if (!study.topic || !study.memory_hook) {
    throw new Error('Gemini must return a topic and a memory hook.');
  }
  return study;
}

async function generateStudy(topic, slotLabel) {
  const prompt = [
    `Create one hourly study alert for ${EXAM_NAME}.`,
    `Topic: ${topic}`,
    `Study slot: ${slotLabel} IST.`,
    '',
    'Return ONLY valid JSON with this exact shape:',
    '{"topic":"...","points":["...","...","...","...","...","..."],"memory_hook":"...","quizzes":[{"question":"...","options":["...","...","...","..."],"correct_option_id":0,"explanation":"..."},{"question":"...","options":["...","...","...","..."],"correct_option_id":0,"explanation":"..."}]}',
    '',
    'Rules:',
    '- Exactly 6 concise, accurate, exam-focused points.',
    '- Use only well-established civil-engineering facts. Do not invent code clause numbers, formulas, limits or numerical values; omit a number if you are not certain of it.',
    '- Make the memory hook short and genuinely useful.',
    '- Exactly 2 practice questions, each with 4 distinct options and one unambiguously correct answer.',
    '- Keep each question under 280 characters, each option under 95 characters, and each explanation under 190 characters.',
    '- Vary correct_option_id between the two questions where sensible.',
    '- Do not include markdown, HTML or text outside the JSON object.',
  ].join('\n');

  const data = await fetchJson(
    'https://generativelanguage.googleapis.com/v1/interactions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_API_KEY,
      },
      body: JSON.stringify({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are a careful civil-engineering exam tutor. Accuracy matters more than novelty.',
        generation_config: {
          temperature: 0.4,
          max_output_tokens: 2048,
        },
      }),
    },
    'Gemini API',
  );

  return validateStudy(parseStudyJson(extractGeminiText(data)));
}

async function telegram(method, payload) {
  const data = await fetchJson(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    `Telegram ${method}`,
  );
  if (!data?.ok) throw new Error(`Telegram ${method} failed: ${data?.description ?? 'Unknown error'}`);
  return data.result;
}

async function sendStudyMessage(study, slotLabel) {
  const points = study.points
    .map((point, index) => `${index + 1}. ${escapeHtml(cleanText(point, 420))}`)
    .join('\n');
  const text = [
    `📚 <b>${escapeHtml(EXAM_NAME)} — Hourly Study Alert</b>`,
    `🕐 <b>${escapeHtml(slotLabel)} IST</b>`,
    '',
    `🎯 <b>${escapeHtml(cleanText(study.topic, 180))}</b>`,
    '',
    points,
    '',
    `🧠 <b>Memory Hook:</b> ${escapeHtml(cleanText(study.memory_hook, 420))}`,
    '',
    '<i>AI-generated practice — please verify important values against your standard textbook/code.</i>',
  ].join('\n');

  await telegram('sendMessage', {
    chat_id: TELEGRAM_CHAT_ID,
    text: text.length <= 4096 ? text : `${text.slice(0, 4090)}…`,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
}

async function sendQuiz(quiz, number) {
  const question = cleanText(`Quiz ${number}: ${quiz.question}`, 300);
  const options = quiz.options.map((option) => String(option).replace(/\s+/g, ' ').trim());
  const explanation = cleanText(quiz.explanation, 200);

  // Telegram quiz polls reject any option longer than 100 characters.
  if (options.some((option) => option.length === 0 || option.length > 100)) {
    const lines = options.map(
      (option, index) => `${String.fromCharCode(65 + index)}. ${escapeHtml(option)}`,
    );
    const answer = String.fromCharCode(65 + quiz.correct_option_id);
    await telegram('sendMessage', {
      chat_id: TELEGRAM_CHAT_ID,
      text: [
        `❓ <b>${escapeHtml(question)}</b>`,
        '',
        ...lines,
        '',
        `<tg-spoiler>Answer: ${answer}. ${escapeHtml(explanation)}</tg-spoiler>`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  await telegram('sendPoll', {
    chat_id: TELEGRAM_CHAT_ID,
    question,
    options,
    type: 'quiz',
    correct_option_id: quiz.correct_option_id,
    explanation,
    is_anonymous: false,
  });
}

async function main() {
  const now = istNow();
  const startHour = Number(START_HOUR_IST);
  const hoursPerDay = Number(HOURS_PER_DAY);
  const endHour = startHour + hoursPerDay - 1;
  const slotLabel = `${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}`;

  if (FORCE_SEND !== '1' && (now.hour < startHour || now.hour > endHour)) {
    console.log(`Outside the ${startHour}:00-${endHour}:00 IST study window (${slotLabel} IST); skipping.`);
    return;
  }

  const daySeed = now.year * 372 + now.month * 31 + now.day;
  const topic = TOPICS[(daySeed + now.hour) % TOPICS.length];
  const study = await generateStudy(topic, slotLabel);

  await sendStudyMessage(study, slotLabel);
  await sendQuiz(study.quizzes[0], 1);
  await sendQuiz(study.quizzes[1], 2);
  console.log(`Sent study alert and 2 quiz polls for ${slotLabel} IST: ${study.topic}`);
}

main().catch((error) => {
  console.error(error?.message ?? error);
  process.exitCode = 1;
});
