#!/usr/bin/env node
/**
 * SankalpPrep — Standalone Syllabus-Locked Telegram Bot & Plain-HTTP Job Scraper
 * Zero npm dependencies (Node 20+ built-ins only).
 * Runs in a PRIVATE GitHub Actions repo even when your laptop is OFF.
 *
 * Required GitHub Secrets (for live send):
 *   TELEGRAM_BOT_TOKEN   - From @BotFather on Telegram
 *   TELEGRAM_CHAT_ID     - Your numeric chat ID (from @userinfobot)
 *   GEMINI_API_KEY       - Required ONLY for study_capsule mode (NOT used for job_alert mode!)
 *
 * Optional env vars:
 *   JOB_ALERT_MODE       - Set "1" for daily 7:30 AM IST plain-HTTP govt job scraper (zero Gemini calls)
 *   START_HOUR_IST       - Default: 5  (5:00 AM IST)
 *   HOURS_PER_DAY        - Default: 18 (5:00 AM – 10:00 PM IST)
 *   FORCE_SEND           - Set "1" to send outside active IST hours
 *   DRY_RUN              - Set "1" to print formatted Telegram messages without calling Telegram API
 *   WRITE_DRY            - Set "1" (with DRY_RUN=1) to also update JSON state files during a local test
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const COVERED_FILE = path.join(REPO_ROOT, 'covered_topics.json');
const SEEN_FILE = path.join(REPO_ROOT, 'seen_notifications.json');
const ASKED_FILE = path.join(REPO_ROOT, 'asked_questions.json');
const SENT_SLOTS_FILE = path.join(REPO_ROOT, 'sent_slots.json');

// 7 Official Government Recruitment Portals (plain HTTP fetch, zero Gemini search dependency)
const OFFICIAL_PORTALS = [
  {
    key: 'tgpsc.gov.in',
    department: 'TGPSC (Telangana)',
    urls: ['https://www.tgpsc.gov.in', 'https://tgpsc.gov.in', 'https://websitenew.tgpsc.gov.in'],
  },
  {
    key: 'cdma.telangana.gov.in',
    department: 'CDMA / MA&UD Telangana',
    urls: ['https://cdma.telangana.gov.in'],
  },
  {
    key: 'tgslprb.in',
    department: 'TGSLPRB (Telangana Police)',
    urls: ['https://www.tgslprb.in', 'https://tgslprb.in'],
  },
  {
    key: 'ssc.gov.in',
    department: 'Staff Selection Commission (SSC)',
    urls: ['https://ssc.gov.in', 'https://ssc.gov.in/api/general-website/portal/records?page=1&limit=15&contentType=notice-boards&key=createdAt&order=DESC'],
  },
  {
    key: 'upsc.gov.in',
    department: 'UPSC',
    urls: ['https://upsc.gov.in/whats-new', 'https://upsc.gov.in'],
  },
  {
    key: 'ibps.in',
    department: 'IBPS',
    urls: ['https://www.ibps.in', 'https://ibps.in'],
  },
  {
    key: 'rrbcdg.gov.in',
    department: 'RRB Chandigarh (Railways)',
    urls: ['https://www.rrbcdg.gov.in', 'https://rrbcdg.gov.in'],
  },
];

// Fallback 30-topic syllabus (mirrors covered_topics.json — exact 40% weak-area weighting: 12/30)
const DEFAULT_SYLLABUS = [
  { id: 'ca_01', topic: 'Telangana Welfare Schemes, Guarantees & Key G.O.s', subject: 'Current Affairs', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: true },
  { id: 'hm_01', topic: 'Asaf Jahis (Nizams) & Salar Jung Reforms', subject: 'History & Telangana Movement', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: true },
  { id: 'tp_01', topic: 'Engineering Drawing, Scales, Lines & IS Symbols', subject: 'TPBO Paper-II', exam: 'TPBO/AE', examTags: ['TPBO', 'AE'], isWeakArea: false },
  { id: 'po_01', topic: 'Indian Constitution: Preamble, Fundamental Rights & DPSP', subject: 'Indian Polity', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: false },
  { id: 'ca_02', topic: 'Telangana State Budget, Economy & Major Policy Updates', subject: 'Current Affairs', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: true },
  { id: 'ae_01', topic: 'Cement, Bricks, Timber & Concrete Tech (IS 456 Basics)', subject: 'AE/AEE Civil', exam: 'AE/TPBO', examTags: ['AE', 'TPBO'], isWeakArea: false },
  { id: 'hm_02', topic: '1948 Police Action (Operation Polo) & End of Nizam Rule', subject: 'History & Telangana Movement', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: true },
  { id: 'ec_01', topic: 'Indian Economy: RBI, Repo Rate, Inflation & Union Budget', subject: 'Economy', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: false },
  { id: 'ca_03', topic: 'National Schemes, New Acts, Bills & Cabinet Decisions', subject: 'Current Affairs', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: true },
  { id: 'tp_02', topic: 'Brick Bonds, Stone Masonry & Mortar Ratios', subject: 'TPBO Paper-II', exam: 'TPBO/AE', examTags: ['TPBO', 'AE'], isWeakArea: false },
  { id: 'hm_03', topic: '1956 Merger, SRC Report & Gentlemen\'s Agreement', subject: 'History & Telangana Movement', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: true },
  { id: 'ae_02', topic: 'Strength of Materials: Stress, Strain, SFD & BMD Basics', subject: 'AE/AEE Civil', exam: 'AE', examTags: ['AE'], isWeakArea: false },
  { id: 'ge_01', topic: 'Telangana Geography: Districts, Rivers, Soils & Forests', subject: 'Geography & Society', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: false },
  { id: 'ca_04', topic: 'Awards, Sports, Summits & Important Days (Last 6 Months)', subject: 'Current Affairs', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: true },
  { id: 'hm_04', topic: '1969 Telangana Agitation, Mulki Rules & Six-Point Formula', subject: 'History & Telangana Movement', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: true },
  { id: 'tp_03', topic: 'Foundations, Plinth, DPC & Damp-Proofing Basics', subject: 'TPBO Paper-II', exam: 'TPBO/AE', examTags: ['TPBO', 'AE'], isWeakArea: false },
  { id: 'ae_03', topic: 'Surveying & Levelling: Chain, Compass, Benchmarks & Contours', subject: 'AE/AEE Civil', exam: 'AE/TPBO', examTags: ['AE', 'TPBO'], isWeakArea: false },
  { id: 'po_02', topic: 'Parliament, State Legislature & 73rd/74th Local Bodies', subject: 'Indian Polity', exam: 'G2/G3/G4/TPBO', examTags: ['G2', 'G3', 'G4', 'TPBO'], isWeakArea: false },
  { id: 'ca_05', topic: 'ISRO Missions, Science, Defence & Climate Updates', subject: 'Current Affairs', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: true },
  { id: 'hm_05', topic: 'Satavahanas, Kakatiyas & Qutb Shahis of Telangana', subject: 'History & Telangana Movement', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: true },
  { id: 'ae_04', topic: 'Fluid Mechanics, Hydraulics & Soil Mechanics Basics', subject: 'AE/AEE Civil', exam: 'AE', examTags: ['AE'], isWeakArea: false },
  { id: 'ec_02', topic: 'Telangana Economy, Irrigation Projects & Agriculture', subject: 'Economy', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: false },
  { id: 'ge_02', topic: 'Telangana Society, Festivals, Art & Social Issues', subject: 'Geography & Society', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: false },
  { id: 'tp_04', topic: 'Roofs, Trusses, Stairs, Doors & Municipal Building Rules', subject: 'TPBO Paper-II', exam: 'TPBO', examTags: ['TPBO'], isWeakArea: false },
  { id: 'ca_06', topic: 'Appointments, Reports, Indices & Rankings (Last 6 Months)', subject: 'Current Affairs', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: true },
  { id: 'hm_06', topic: '1971–2014 Telangana Movement to Statehood Formation', subject: 'History & Telangana Movement', exam: 'G2/G3/G4', examTags: ['G2', 'G3', 'G4'], isWeakArea: true },
  { id: 'ae_05', topic: 'Water Supply (IS 10500), Sewage, Highways & Estimation', subject: 'AE/AEE Civil', exam: 'AE/TPBO', examTags: ['AE', 'TPBO'], isWeakArea: false },
  { id: 'ge_03', topic: 'Indian Geography: Monsoon, Rivers, Soils & Minerals', subject: 'Geography & Society', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: false },
  { id: 'sc_01', topic: 'General Science, Human Diseases, Environment & Disasters', subject: 'Science & G4 Aptitude', exam: 'G2/G3/G4/TPBO/AE', examTags: ['G2', 'G3', 'G4', 'TPBO', 'AE'], isWeakArea: false },
  { id: 'g4_01', topic: 'Secretarial Reasoning, Arithmetic, DI & Basic English', subject: 'Science & G4 Aptitude', exam: 'G4/G2/G3', examTags: ['G4', 'G2', 'G3'], isWeakArea: false },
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
    isoIst: `${year}-${month}-${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`,
    hour,
    minute,
    label: `${String(hr12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${period} IST`,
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

function decodeEntities(raw) {
  return String(raw || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code) || 32))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.warn(`Warning: could not parse ${path.basename(filePath)}, using fallback:`, err instanceof Error ? err.message : err);
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

function normalizeQuestionText(q) {
  return String(q || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function questionHash(q) {
  return crypto.createHash('sha256').update(normalizeQuestionText(q)).digest('hex').slice(0, 16);
}
function loadAskedState() {
  const raw = readJsonSafe(ASKED_FILE, null);
  const asked = Array.isArray(raw?.asked) ? raw.asked : [];
  return { asked };
}
function saveAskedState(asked) {
  writeJsonAtomic(ASKED_FILE, { asked: asked.slice(-2000), lastUpdated: new Date().toISOString() });
}
function getSlotId(ist) { return `${ist.dateKey}-${String(ist.hour).padStart(2, '0')}`; }
function loadSentSlots() {
  const raw = readJsonSafe(SENT_SLOTS_FILE, null);
  const slots = Array.isArray(raw?.slots) ? raw.slots.filter((x) => typeof x === 'string') : [];
  return { slots };
}
function saveSentSlots(slots) {
  writeJsonAtomic(SENT_SLOTS_FILE, { slots: slots.slice(-500), lastUpdated: new Date().toISOString() });
}
function shouldSkipSlot({ slotId, sentSlots, forceSend, dryRun }) {
  if (forceSend || dryRun) return false;
  return sentSlots.includes(slotId);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function getSixMonthsAgoKey(istDateKey) {
  const d = new Date(`${istDateKey}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 6);
  return d.toISOString().slice(0, 10);
}

function telegramRetryDelayMs({ status, data, attempt }) {
  const retryAfter = Number(data?.parameters?.retry_after);
  if (status === 429 && Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(60000, Math.max(1000, retryAfter * 1000));
  }
  return Math.min(15000, 1000 * 2 ** attempt);
}
async function telegramCall(botToken, method, payload, fetchImpl = fetch) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      let data = {};
      try { data = await res.json(); } catch { data = {}; }
      if (res.ok && data.ok) return data;
      const status = res.status;
      lastErr = new Error(`Telegram ${method} failed: ${data.description || status}`);
      const retryable = status === 429 || status >= 500;
      if (!retryable || attempt === 2) throw lastErr;
      await sleep(telegramRetryDelayMs({ status, data, attempt }));
    } catch (e) {
      if (e === lastErr) throw e;
      lastErr = e;
      if (attempt === 2) throw e;
      await sleep(telegramRetryDelayMs({ status: 0, data: {}, attempt }));
    }
  }
  throw lastErr || new Error(`Telegram ${method} failed`);
}

// ---------------------------------------------------------------------------
// MODE 1: SYLLABUS-LOCKED STUDY CAPSULE + covered_topics.json ROTATION
// ---------------------------------------------------------------------------
function loadCoveredState() {
  const raw = readJsonSafe(COVERED_FILE, null);
  const syllabus = Array.isArray(raw?.syllabus) && raw.syllabus.length >= 10 ? raw.syllabus : DEFAULT_SYLLABUS;
  const covered = Array.isArray(raw?.covered) ? raw.covered : [];
  const cycle = Number.isInteger(raw?.cycle) && raw.cycle >= 1 ? raw.cycle : 1;
  return {
    syllabusVersion: raw?.syllabusVersion || 'tgpsc-5in1-v1',
    cycle,
    totalTopics: syllabus.length,
    weakAreaWeightPct: Math.round((syllabus.filter((t) => t.isWeakArea).length / syllabus.length) * 100),
    lastUpdated: raw?.lastUpdated || null,
    syllabus,
    covered,
  };
}

function selectNextSyllabusTopic(state) {
  const sentIdsThisCycle = new Set(
    state.covered
      .filter((entry) => Number(entry.cycle || 1) === state.cycle)
      .map((entry) => entry.id)
  );
  const remaining = state.syllabus.filter((item) => !sentIdsThisCycle.has(item.id));
  if (remaining.length > 0) {
    return { topic: remaining[0], nextCycle: state.cycle, wrapped: false };
  }
  // Full cycle completed! Advance cycle and restart from first syllabus topic
  return { topic: state.syllabus[0], nextCycle: state.cycle + 1, wrapped: true };
}

async function generateStudyCapsule({ apiKey, item, dateKey, cycle, avoidQuestions = [] }) {
  const sixMonthsAgo = getSixMonthsAgoKey(dateKey);
  const isCurrentAffairs = item.subject === 'Current Affairs';
  const isHistory = item.subject === 'History & Telangana Movement';
  const isCivil = item.subject === 'TPBO Paper-II' || item.subject === 'AE/AEE Civil';

  const focusRule = isCurrentAffairs
    ? `CURRENT AFFAIRS RULE: Only facts from the last 6 months (${sixMonthsAgo} to ${dateKey}) relevant to Telangana, India, or govt schemes. If you are NOT sure of a fact, write "verify" instead of guessing.`
    : isHistory
      ? 'HISTORY RULE: Focus strictly on Telangana movement, Asaf Jahis, Salar Jung reforms, 1948 police action, 1956 merger, 1969 agitation, 2014 formation, or exact syllabus dynasty dates, names, places, and acts.'
      : isCivil
        ? 'CIVIL/TPBO RULE: Give only exam facts (IS codes, standard values, dimensions, rules, Telangana municipal points). If a technical term is unavoidable, explain it in max 5 words inside brackets, like "DPC (stops wall dampness)".'
        : 'SYLLABUS RULE: Focus strictly on dates, names, places, articles, acts, numbers, and Telangana-specific points.';

  const prompt = [
    'You are a Telangana PSC coach for ONE aspirant who needs TGPSC Group-II, III, IV, TPBO (G.O. Ms. No. 150) and Telangana AE/AEE Civil.',
    'Weak areas: Current Affairs and History/Telangana Movement.',
    `INPUT TOPIC (use ONLY this syllabus topic, never switch or invent a topic): "${item.topic}" (Subject: ${item.subject}, Cycle #${cycle}).`,
    `Exam Tag: "${item.exam}".`,
    'STRICT RULES:',
    '1. Write in simple English (short sentences, 8th-grade level). Final Telegram message MUST be UNDER 1200 characters.',
    '2. NO hard-word glossary. NO derivations. NO long theory. If a technical term is unavoidable, explain it in max 5 words inside brackets.',
    '3. Give only exam-relevant facts: dates, names, places, articles, acts, numbers, Telangana-specific points.',
    `4. ${focusRule}`,
    '5. Never include topics outside Group-II/III/IV, TPBO or AE Civil syllabus.',
    '6. Same topic may repeat ONLY with harder or new-angle questions. Exact repeats and same-level reworded repeats are banned. No All of the above / None of the above options. 4 distinct plausible options, one unambiguous answer.',
    'Return ONLY valid JSON (no markdown fences):',
    '{',
    `  "topicTitle": "${item.topic.slice(0, 56)}",`,
    `  "examTag": "${item.exam}",`,
    '  "keyPoints": ["5 to 7 short ONE-LINE facts (max 64 chars each)"],',
    '  "memoryHook": "1 line memory trick (max 68 chars)",',
    '  "mcqs": [',
    '    {',
    '      "question": "Short TGPSC-style question (max 88 chars)",',
    '      "options": ["opt A (max 20 chars)", "opt B", "opt C", "opt D"],',
    '      "correctIndex": 0,',
    '      "explanation": "1-line reason (max 52 chars)"',
    '    }',
    '  ]',
    '}',
    'Counts: 5-7 keyPoints, 1 memoryHook, EXACTLY 5 mcqs with verified correctIndex (0=A, 1=B, 2=C, 3=D). Make sure all 5 questions are distinct.',
    ...(avoidQuestions.length ? ['ALREADY ASKED - do NOT repeat or reword any of these; pick different facts/angles:', ...avoidQuestions.slice(-120).map((q) => `- ${q}`)] : []),
  ].join('\n');

  const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  let parsed;
  let lastErr = null;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            model,
            input: prompt,
            generation_config: {
              temperature: 0.7,
              thinking_level: 'medium',
            },
          }),
          signal: AbortSignal.timeout(25000),
        });
        const bodyText = await res.text();
        if (!res.ok) {
          if (res.status === 503 || res.status === 429) {
            lastErr = new Error(`Gemini API HTTP ${res.status}: ${bodyText.slice(0, 260)}`);
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          throw new Error(`Gemini API HTTP ${res.status}: ${bodyText.slice(0, 260)}`);
        }
        try {
          parsed = extractJsonObject(extractTextFromInteraction(JSON.parse(bodyText)));
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
    }
    if (lastErr === null) break;
  }
  if (lastErr) throw lastErr;
  const keyPoints = Array.isArray(parsed.keyPoints)
    ? parsed.keyPoints.map((p) => String(p).replace(/[*_`]/g, '').trim()).filter(Boolean).slice(0, 7)
    : [];
  const mcqs = Array.isArray(parsed.mcqs)
    ? parsed.mcqs
        .filter((m) => m && m.question && Array.isArray(m.options) && m.options.length === 4)
        .slice(0, 5)
        .map((m) => ({
          question: String(m.question).trim(),
          options: m.options.map((o) => String(o).trim()),
          correctIndex: Math.min(3, Math.max(0, Number(m.correctIndex) || 0)),
          explanation: String(m.explanation || '').trim(),
        }))
    : [];

  if (keyPoints.length < 5 || mcqs.length < 5) {
    throw new Error(`Incomplete capsule returned (points=${keyPoints.length}, mcqs=${mcqs.length}).`);
  }

  return {
    topicTitle: String(parsed.topicTitle || item.topic).trim(),
    examTag: String(parsed.examTag || item.exam).trim(),
    keyPoints,
    mcqs,
    memoryHook: String(parsed.memoryHook || '').trim(),
  };
}


// Static fallback bank: used ONLY when Gemini fails / duplicates exhaust.
// Simple verified facts; each use is duplicate-checked vs asked history.
const FALLBACK_MCQS = [
  ['M20 concrete mix ratio is?', ['1:1.5:3','1:2:4','1:3:6','1:1:2'], 0, 'M20 = 1:1.5:3'],
  ['DPC mainly stops?', ['Rising dampness','Rain noise','Heat','Cracks'], 0, 'DPC stops wall dampness'],
  ['Standard brick size in India?', ['190x90x90 mm','200x100x100','230x110x70','150x75x75'], 0, 'Modular brick 190x90x90'],
  ['IS 456 deals with?', ['Plain/RCC concrete','Steel','Soil','Roads'], 0, 'IS 456 = concrete code'],
  ['Contour lines join points of?', ['Equal elevation','Equal slope','Equal area','Equal depth'], 0, 'Contour = equal height'],
  ['Benchmark in levelling is?', ['Fixed reference point','Turning point','Staff point','Datum line'], 0, 'BM = known elevation'],
  ['Camber in road is for?', ['Drainage','Speed','Grip only','Widening'], 0, 'Camber drains water'],
  ['Telangana formation day?', ['2 June 2014','1 Nov 1956','15 Aug 1947','26 Jan 1950'], 0, 'Formed 2 June 2014'],
  ['Operation Polo was in?', ['1948','1956','1969','2014'], 0, 'Police action 1948'],
  ['First CM of Telangana?', ['K. Chandrashekar Rao','N. Chandrababu','Y.S. Rajasekhara','Kiran Kumar'], 0, 'KCR first CM'],
  ['Article 370 related to?', ['Jammu & Kashmir','Telangana','Goa','Sikkim'], 0, 'Art 370 J&K'],
  ['73rd Amendment relates to?', ['Panchayati Raj','Municipalities','GST','Education'], 0, '73rd = Panchayat'],
  ['74th Amendment relates to?', ['Municipalities','Panchayat','GST','Judiciary'], 0, '74th = Municipality'],
  ['RBI established in?', ['1935','1947','1950','1969'], 0, 'RBI 1935'],
  ['Repo rate is set by?', ['RBI','SEBI','NITI Aayog','Finance Ministry'], 0, 'RBI sets repo'],
  ['Godavari river origin?', ['Trimbakeshwar','Mahabaleshwar','Amarkantak','Coorg'], 0, 'Godavari Trimbak'],
  ['Krishna river flows through?', ['Telangana','Rajasthan','Punjab','Assam'], 0, 'Krishna in Telangana'],
  ['Charminar built by?', ['Quli Qutb Shah','Akbar','Aurangzeb','Salar Jung'], 0, 'Built 1591 Qutb Shah'],
  ['Salar Jung was?', ['Diwan of Hyderabad','Nizam','Governor','CM'], 0, 'Salar Jung Diwan'],
  ['Mulki rules related to?', ['Local jobs','Land tax','Water','Railways'], 0, 'Mulki = local jobs'],
  ['Gentlemen Agreement year?', ['1956','1948','1969','2014'], 0, 'Agreement 1956'],
  ['Unit of stress is?', ['N/mm2','kN','m','kg'], 0, 'Stress = force/area'],
  ['Slump test measures?', ['Workability','Strength','Density','Setting'], 0, 'Slump = workability'],
  ['Curing of concrete mainly for?', ['Hydration/strength','Colour','Weight','Speed'], 0, 'Curing aids hydration'],
  ['Frog in brick helps?', ['Bonding mortar','Weight','Colour','Firing'], 0, 'Frog improves bond'],
  ['Plinth level is?', ['Ground floor level','Roof level','Foundation base','Road level'], 0, 'Plinth = floor level'],
  ['Septic tank works by?', ['Sedimentation','Filtration only','Boiling','Chlorination'], 0, 'Solids settle down'],
  ['Gradient 1 in 100 means?', ['1 rise per 100 run','100 rise per 1','1 degree','100 m height'], 0, 'Rise/run ratio'],
  ['Chain surveying suits?', ['Small flat area','Large hills','Sea','Forest dense'], 0, 'Chain for small area'],
  ['Fundamental Rights are in?', ['Part III','Part IV','Part I','Part V'], 0, 'Rights Part III'],
  ['DPSP are in?', ['Part IV','Part III','Part II','Part VI'], 0, 'DPSP Part IV'],
  ['Preamble words socialist/secular added by?', ['42nd Amendment','44th','52nd','73rd'], 0, '42nd Amendment 1976'],
  ['Hyderabad founded by?', ['Quli Qutb Shah','Asaf Jah I','Salar Jung','Akbar'], 0, 'Founded 1591'],
  ['Kakatiya capital was?', ['Warangal','Hyderabad','Karimnagar','Nizamabad'], 0, 'Kakatiya Warangal'],
  ['Ramappa temple is in?', ['Mulugu district','Hyderabad','Adilabad','Khammam'], 0, 'Ramappa Mulugu'],
  ['M15 concrete nominal mix ratio is?', ['1:3:6','1:2:4','1:1.5:3','1:1:2'], 1, 'M15 = 1:2:4'],
  ['Initial setting time of OPC is not less than?', ['10 min','30 min','60 min','90 min'], 1, 'IST of OPC = 30 min'],
  ['One bag of cement weighs?', ['40 kg','45 kg','50 kg','55 kg'], 2, 'Cement bag = 50 kg'],
  ['IS 800 is the code for?', ['Concrete','Steel structures','Soil','Masonry'], 1, 'IS 800 = steel'],
  ['Theodolite measures?', ['Distance only','Angles','Elevation only','Area'], 1, 'Theodolite measures angles'],
  ['Telangana state bird is?', ['Peacock','Indian Roller','Parrot','Koel'], 1, 'State bird: Indian Roller'],
  ['Kaleshwaram project is on which river?', ['Krishna','Godavari','Manjira','Tungabhadra'], 1, 'Kaleshwaram on Godavari'],
  ['Article 21 protects?', ['Life and personal liberty','Property','Trade','Vote'], 0, 'Art 21 = life/liberty'],
  ['GST was launched in India on?', ['1 Apr 2017','1 Jul 2017','15 Aug 2017','1 Jan 2018'], 1, 'GST from 1 July 2017'],
  ['SI unit of force is?', ['Joule','Newton','Watt','Pascal'], 1, 'Force in newtons'],
  // Bank expanded 2 Jan 2027 after exhaustion (run #290): 60 more verified facts.
  ['M10 concrete nominal mix ratio is?', ['1:3:6','1:2:4','1:1.5:3','1:4:8'], 0, 'M10 = 1:3:6'],
  ['M25 concrete nominal mix ratio is?', ['1:1:2','1:1.5:3','1:2:4','1:3:6'], 0, 'M25 = 1:1:2'],
  ['Final setting time of OPC is not more than?', ['300 min','600 min','30 min','120 min'], 1, 'FST of OPC max 600 min'],
  ['IS 383 deals with?', ['Aggregates','Cement','Steel','Bricks'], 0, 'IS 383 = aggregates'],
  ['IS 1077 deals with?', ['Clay bricks','Concrete','Soil','Timber'], 0, 'IS 1077 = clay bricks'],
  ['Fineness of cement is tested by?', ['Vicat','Sieve/Blain','Slump cone','Le Chatelier'], 1, 'Fineness by sieve'],
  ['Soundness of cement is tested by?', ['Vicat','Le Chatelier','Slump','Cube test'], 1, 'Soundness: Le Chatelier'],
  ['Compressive strength test uses cube of size?', ['100 mm','150 mm','200 mm','70.7 mm'], 1, 'Cube 150 mm side'],
  ['Water-cement ratio mainly controls?', ['Strength','Colour','Weight','Setting colour'], 0, 'Lower w/c, more strength'],
  ['Honeycombing in concrete is due to?', ['Poor compaction','More curing','Extra cement','Low slump only'], 0, 'Poor compaction voids'],
  ['Minimum cover for RCC slab (mild) is?', ['15 mm','20 mm','40 mm','75 mm'], 1, 'Slab cover 20 mm'],
  ['Lap length in tension for Fe415 is about?', ['30d','40d','47d','60d'], 2, 'Ld tension ~47d Fe415'],
  ['Stirrups in a beam mainly resist?', ['Shear','Bending','Torsion only','Axial load'], 0, 'Stirrups resist shear'],
  ['One-way slab spans mainly in?', ['One direction','Two directions','Diagonal','Circular'], 0, 'Ly/Lx > 2 one-way'],
  ['Two-way slab condition is Ly/Lx?', ['> 2','< 2','= 4','> 5'], 1, 'Ly/Lx < 2 two-way'],
  ['Safe bearing capacity is measured in?', ['kN/m2','kN','m','kg'], 0, 'SBC in kN/m2'],
  ['Black cotton soil is known for?', ['Swelling/shrinkage','High bearing','No cracks','Sand content'], 0, 'Expansive clay soil'],
  ['Standard Proctor test finds?', ['Max dry density','Permeability','Shear strength','Liquid limit'], 0, 'OMC and MDD'],
  ['Atterberg limits relate to?', ['Soil consistency','Concrete','Steel','Roads'], 0, 'LL, PL of soil'],
  ['Unit weight of RCC is taken as?', ['24 kN/m3','25 kN/m3','20 kN/m3','18 kN/m3'], 1, 'RCC = 25 kN/m3'],
  ['Unit weight of plain concrete is?', ['24 kN/m3','25 kN/m3','16 kN/m3','12 kN/m3'], 0, 'PCC = 24 kN/m3'],
  ['Density of steel is?', ['7850 kg/m3','2500 kg/m3','1000 kg/m3','1440 kg/m3'], 0, 'Steel 7850 kg/m3'],
  ['Density of cement is?', ['1440 kg/m3','7850 kg/m3','1000 kg/m3','2500 kg/m3'], 0, 'Cement 1440 kg/m3'],
  ['1 hectare equals?', ['10000 m2','1000 m2','4047 m2','100 m2'], 0, '1 ha = 10000 m2'],
  ['1 acre is about?', ['4047 m2','10000 m2','1000 m2','2500 m2'], 0, 'Acre ~4047 m2'],
  ['Contour interval depends on?', ['Scale and terrain','Colour','North direction','Chain length'], 0, 'Scale/terrain decide CI'],
  ['Rise and fall method is used in?', ['Levelling','Chaining','Compass','Plane table'], 0, 'Levelling calculations'],
  ['Height of instrument method checks by?', ['Sum BS - Sum FS','Area','Bearing','Slope'], 0, 'Arithmetic check BS-FS'],
  ['Magnetic bearing is measured from?', ['Magnetic north','True north','South','East'], 0, 'From magnetic north'],
  ['Whole circle bearing ranges?', ['0-360 deg','0-90 deg','0-180 deg','90-270 deg'], 0, 'WCB 0 to 360'],
  ['Fore bearing and back bearing differ by?', ['180 deg','90 deg','45 deg','360 deg'], 0, 'FB-BB = 180 deg'],
  ['Local attraction affects?', ['Compass readings','Levelling','Chaining','Area'], 0, 'Disturbs needle'],
  ['Plane table surveying is best for?', ['Small-scale maps','Underground','Long tunnels','Sea survey'], 0, 'Graphical small maps'],
  ['Tacheometry is used for?', ['Distance/elevation','Angles only','Area only','Bearing'], 0, 'Stadia distance/height'],
  ['Superelevation is provided on?', ['Curves','Straight roads','Bridges only','Footpaths'], 0, 'Banking on curves'],
  ['IRC is related to?', ['Roads','Railways','Buildings','Dams'], 0, 'Indian Roads Congress'],
  ['Bitumen is obtained from?', ['Petroleum','Coal only','Limestone','Clay'], 0, 'Petroleum product'],
  ['WBM stands for?', ['Water Bound Macadam','Wet Bitumen Mix','Wide Base Material','Water Brick Masonry'], 0, 'Water Bound Macadam'],
  ['Minimum width of a residential street (local) is about?', ['9 m','3 m','30 m','60 m'], 0, 'Local street ~9 m'],
  ['FSI/FAR controls?', ['Built-up area','Height only','Parking','Road width'], 0, 'Floor area ratio'],
  ['Setback in building rules means?', ['Open space from boundary','Extra floor','Parking bay','Stair width'], 0, 'Leave open margin'],
  ['Telangana Municipalities Act year?', ['2019','2014','1956','2020'], 0, 'Municipalities Act 2019'],
  ['GHMC stands for?', ['Greater Hyderabad Municipal Corp','Greater Hyderabad Metro Council','Govt Housing Municipal Corp','Greater Hyderabad Management Corp'], 0, 'Greater Hyderabad MC'],
  ['DTCP in Telangana relates to?', ['Town and Country Planning','Transport','Tourism','Taxes'], 0, 'Director Town/Country Plan'],
  ['First Governor of Telangana was?', ['E.S.L. Narasimhan','Tamilisai Soundararajan','K. Chandrashekar Rao','N. Chandrababu Naidu'], 0, 'Narasimhan first Governor'],
  ['Telangana Legislative Assembly seats are?', ['119','175','294','60'], 0, '119 Assembly seats'],
  ['Telangana Lok Sabha seats are?', ['17','25','42','7'], 0, '17 Lok Sabha seats'],
  ['Rajya Sabha seats from Telangana are?', ['7','17','12','5'], 0, '7 Rajya Sabha seats'],
  ['Bathukamma is a festival of?', ['Flowers','Harvest only','Fire','Rain'], 0, 'Floral festival'],
  ['Bonalu is dedicated to goddess?', ['Mahakali','Lakshmi','Saraswati','Durga only'], 0, 'Bonalu for Mahakali'],
  ['Sammakka Saralamma Jatara is held at?', ['Medaram','Warangal city','Hyderabad','Nizamabad'], 0, 'Medaram Jatara'],
  ['Nagarjuna Sagar dam is on?', ['Krishna','Godavari','Manjira','Bhima'], 0, 'On Krishna river'],
  ['Srisailam dam is on which river?', ['Krishna','Godavari','Tungabhadra','Penna'], 0, 'Srisailam on Krishna'],
  ['Singareni Collieries mines?', ['Coal','Iron','Gold','Limestone'], 0, 'Coal mining company'],
  ['Article 356 relates to?', ['President Rule','Emergency war','Finance','Election'], 0, 'State emergency'],
  ['Article 368 deals with?', ['Constitution amendment','Citizenship','Courts','Finance'], 0, 'Amendment procedure'],
  ['Finance Commission is appointed every?', ['5 years','3 years','10 years','6 years'], 0, 'Every 5 years'],
  ['CAG is appointed by?', ['President','PM','Parliament','Chief Justice'], 0, 'Appointed by President'],
  ['NITI Aayog was formed in?', ['2015','2014','2016','2019'], 0, 'Formed 1 Jan 2015'],
  ['Right to Education Act came into force in?', ['2010','2005','2009','2015'], 0, 'RTE effective 2010'],
].map(([question, options, correctIndex, explanation]) => ({ question, options, correctIndex, explanation }));

function buildFallbackCapsule({ topic, askedHashes }) {
  const picked = [];
  const seen = new Set(askedHashes);
  for (const m of FALLBACK_MCQS) {
    const h = questionHash(m.question);
    if (seen.has(h)) continue;
    seen.add(h);
    // Rotate options so correct answer is not always A.
    const shift = picked.length % 4;
    const options = m.options.map((_, i) => m.options[(i + shift) % 4]);
    const correctIndex = (m.correctIndex - shift + 4) % 4;
    picked.push({ ...m, options, correctIndex });
    if (picked.length === 5) break;
  }
  if (picked.length < 5) {
    throw new Error(`Fallback question bank exhausted: only ${picked.length} new questions left, need 5. Add more fallback questions.`);
  }
  return {
    topicTitle: `${topic.topic.slice(0, 48)} (fallback)`,
    examTag: topic.exam,
    keyPoints: picked.map((m) => m.explanation),
    mcqs: picked,
    memoryHook: 'Fallback hour: revise these 5 facts well.',
    isFallback: true,
  };
}

function formatCapsuleMessages(cap) {
  const letters = ['A', 'B', 'C', 'D'];
  const buildPlain = (kpList, mcqList, trick) => [
    `TOPIC: ${cap.topicTitle} | EXAM: ${cap.examTag}`,
    '',
    'KEY POINTS:',
    ...kpList.map((pt, i) => `${i + 1}. ${pt}`),
    '',
    `MEMORY TRICK: ${trick}`,
    '',
    'MCQs:',
    ...mcqList.flatMap((m, i) => [
      `Q${i + 1}. ${m.question}`,
      m.options.map((o, j) => `${letters[j]}) ${o}`).join(' | '),
      `Ans: ${letters[m.correctIndex]} — ${m.explanation}`,
    ]),
  ].join('\n');

  let kpList = cap.keyPoints.slice(0, 7).map((s) => s.slice(0, 78));
  let trick = cap.memoryHook.slice(0, 82);
  let mcqList = cap.mcqs.slice(0, 5).map((m) => ({
    ...m,
    question: m.question.slice(0, 92),
    options: m.options.map((o) => o.slice(0, 22)),
    explanation: m.explanation.slice(0, 58),
  }));

  let plainMessage = buildPlain(kpList, mcqList, trick);
  if (plainMessage.length >= 1200 && kpList.length > 5) {
    kpList = kpList.slice(0, 5);
    plainMessage = buildPlain(kpList, mcqList, trick);
  }
  if (plainMessage.length >= 1200) {
    kpList = kpList.map((s) => s.slice(0, 58));
    trick = trick.slice(0, 60);
    mcqList = mcqList.map((m) => ({
      ...m,
      question: m.question.slice(0, 72),
      options: m.options.map((o) => o.slice(0, 17)),
      explanation: m.explanation.slice(0, 42),
    }));
    plainMessage = buildPlain(kpList, mcqList, trick);
  }
  // Final safety hard cap under 1200 chars
  if (plainMessage.length > 1195) {
    plainMessage = `${plainMessage.slice(0, 1192)}...`;
  }

  const htmlMessage = [
    `<b>TOPIC:</b> ${escapeHtml(cap.topicTitle)} | <b>EXAM:</b> ${escapeHtml(cap.examTag)}`,
    '',
    '<b>KEY POINTS:</b>',
    ...kpList.map((pt, i) => `${i + 1}. ${escapeHtml(pt)}`),
    '',
    `<b>MEMORY TRICK:</b> ${escapeHtml(trick)}`,
    '',
    '<b>MCQs:</b>',
    ...mcqList.flatMap((m, i) => [
      `<b>Q${i + 1}.</b> ${escapeHtml(m.question)}`,
      m.options.map((o, j) => `${letters[j]}) ${escapeHtml(o)}`).join(' | '),
      `<tg-spoiler>Ans: <b>${letters[m.correctIndex]}</b> — ${escapeHtml(m.explanation)}</tg-spoiler>`,
    ]),
  ].join('\n');

  return { plainMessage, htmlMessage, kpCount: kpList.length, mcqCount: mcqList.length };
}

async function runStudyCapsuleMode({ apiKey, botToken, chatId, dryRun, writeDry, forceSend, ist }) {
  const startHourIst = Number.isFinite(Number(process.env.START_HOUR_IST))
    ? ((Math.round(Number(process.env.START_HOUR_IST)) % 24) + 24) % 24
    : 5;
  const hoursPerDay = Number.isFinite(Number(process.env.HOURS_PER_DAY))
    ? Math.max(1, Math.min(18, Math.round(Number(process.env.HOURS_PER_DAY))))
    : 18;

  const slotPos = getSlotPosition(ist.hour, startHourIst, hoursPerDay);
  if (!slotPos && !forceSend && !dryRun) {
    console.log(`Outside active IST window (${ist.label}). Skipping.`);
    return;
  }

  const slotId = getSlotId(ist);
  const sentSlotsState = loadSentSlots();
  if (shouldSkipSlot({ slotId, sentSlots: sentSlotsState.slots, forceSend, dryRun })) {
    console.log(`Slot ${slotId} already sent. Skipping duplicate.`);
    return;
  }
  if (!apiKey) {
    console.warn('Missing GEMINI_API_KEY; will use static fallback questions.');
  }

  const state = loadCoveredState();
  const { topic, nextCycle, wrapped } = selectNextSyllabusTopic(state);
  const weakCount = state.syllabus.filter((t) => t.isWeakArea).length;
  console.log(
    `Selected syllabus topic [${topic.id}] "${topic.topic}" (${topic.subject} · ${topic.exam}) | Cycle ${nextCycle}${wrapped ? ' (new cycle)' : ''} | Weak-area weight: ${weakCount}/${state.syllabus.length} (${Math.round((weakCount / state.syllabus.length) * 100)}%)`
  );

  const askedState = loadAskedState();
  const askedHashes = new Set(askedState.asked.map((a) => a.hash));
  let cap = null;
  let lastGenErr = null;
  if (apiKey) {
    for (let attempts = 1; attempts <= 5 && !cap; attempts++) {
      try {
        const candidate = await generateStudyCapsule({
          apiKey,
          item: topic,
          dateKey: ist.dateKey,
          cycle: nextCycle,
          avoidQuestions: askedState.asked.map((a) => a.text).filter(Boolean),
        });
        const newHashes = candidate.mcqs.map((m) => questionHash(m.question));
        const allNew = newHashes.every((h) => !askedHashes.has(h));
        const distinct = new Set(newHashes).size === newHashes.length;
        if (allNew && distinct) cap = candidate;
        else lastGenErr = new Error('Duplicate questions generated.');
      } catch (e) {
        lastGenErr = e;
        break; // all Gemini models already retried inside; go fallback
      }
    }
  }
  if (!cap) {
    console.warn(`Gemini capsule unavailable (${lastGenErr ? lastGenErr.message : 'no api key'}); using static fallback bank.`);
    cap = buildFallbackCapsule({ topic, askedHashes });
  }
  const capHashes = cap.mcqs.map((m) => questionHash(m.question));

  const { plainMessage, htmlMessage, kpCount, mcqCount } = formatCapsuleMessages(cap);

  if (dryRun) {
    console.log(`=== DRY RUN CAPSULE (${plainMessage.length} chars) ===`);
    console.log(plainMessage);
    console.log(`DRY RUN OK: len=${plainMessage.length} (<1200=${plainMessage.length < 1200}), points=${kpCount}, mcqs=${mcqCount}`);
    if (!writeDry) return;
  } else {
    await telegramCall(botToken, 'sendMessage', {
      chat_id: chatId,
      text: htmlMessage,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    console.log(`Sent capsule [${topic.id}] "${cap.topicTitle}" (${plainMessage.length} chars) to Telegram.`);
  }
  // Save asked history + slot ONLY after successful send (dry-run without writeDry returns above).
  cap.mcqs.forEach((m, i) => {
    askedState.asked.push({ hash: capHashes[i], text: normalizeQuestionText(m.question), askedAt: new Date().toISOString() });
  });
  saveAskedState(askedState.asked);
  if (!sentSlotsState.slots.includes(slotId)) sentSlotsState.slots.push(slotId);
  saveSentSlots(sentSlotsState.slots);

  // Record sent topic in covered_topics.json so topics never repeat until cycle ends
  const nowIso = new Date().toISOString();
  const existingIdx = state.covered.findIndex((c) => c.id === topic.id && Number(c.cycle || 1) === nextCycle);
  const entry = {
    id: topic.id,
    topic: topic.topic,
    subject: topic.subject,
    exam: topic.exam,
    examTags: topic.examTags || [topic.exam],
    isWeakArea: Boolean(topic.isWeakArea),
    status: existingIdx >= 0 ? state.covered[existingIdx].status : 'Sent',
    sentAt: nowIso,
    cycle: nextCycle,
    revisedAt: existingIdx >= 0 ? state.covered[existingIdx].revisedAt || null : null,
    masteredAt: existingIdx >= 0 ? state.covered[existingIdx].masteredAt || null : null,
    messagePreview: plainMessage.slice(0, 420),
  };

  if (existingIdx >= 0) {
    state.covered[existingIdx] = entry;
  } else {
    state.covered.push(entry);
  }
  state.cycle = nextCycle;
  state.lastUpdated = nowIso;
  state.totalTopics = state.syllabus.length;
  state.weakAreaWeightPct = Math.round((weakCount / state.syllabus.length) * 100);
  writeJsonAtomic(COVERED_FILE, state);
  console.log(`Updated covered_topics.json (cycle=${state.cycle}, covered=${state.covered.length}/${state.syllabus.length}).`);
}

// ---------------------------------------------------------------------------
// MODE 2: DAILY 7:30 AM IST PLAIN-HTTP JOB ALERT (ZERO GEMINI CALLS)
// ---------------------------------------------------------------------------
const NOISE_TITLE_RE = /^(home|about(\s+us)?|contact(\s+us)?|login|sign\s*in|register|skip\s+to|sitemap|disclaimer|privacy|terms|copyright|feedback|faq|help|read\s+more|click\s+here|view\s+all|more|back|next|prev|previous|archive|gallery|tenders?|rti|accessibility|screen\s+reader|hindi|english|telugu|search)$/i;
const RECRUITMENT_ACTION_RE = /\b(notification|recruitment|recruit|vacancy|vacancies|advt|advertisement|direct\s+recruitment|post|posts|exam|examination|apply\s+online|web\s+note|corrigendum|schedule|calendar|short\s+notice|job|jobs|opening|openings|selection)\b/i;
const TARGET_ROLE_RE = /\b(civil|a\.?e\.?|a\.?e\.?e\.?|tpbo|overseer|town\s+planning|diploma|engineer|engineering|j\.?e\.?|group[\s-]*(i|ii|iii|iv|1|2|3|4)|degree|graduate|ntpc|cgl|chsl|s\.?i\.?|sub[\s-]*inspector|constable|clerk|p\.?o\.?|probationary|municipal|ward\s+officer|junior\s+assistant|senior\s+assistant|ese|cse|capf|cds|technical|assistant)\b/i;

function makeNotifId(site, title, url) {
  const norm = `${site}|${title.toLowerCase().replace(/\s+/g, ' ').trim()}|${url.toLowerCase().trim()}`;
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

function extractFieldVacancies(text) {
  const m = text.match(/\b(\d{1,5})\s*(?:vacancies|vacancy|posts?|openings?|seats?)\b/i);
  return m ? `${m[1]} posts` : 'VERIFY ON OFFICIAL PDF';
}

function extractFieldLastDate(text) {
  const m = text.match(/(?:last\s+date|closing\s+date|apply\s+(?:by|till|upto|before)|deadline)[^0-9]{0,20}(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4})/i);
  if (m) return m[1].trim();
  return 'VERIFY ON OFFICIAL PDF';
}

function inferQualification(text) {
  const lower = text.toLowerCase();
  const tags = [];
  if (/\b(b\.?\s*tech|b\.?\s*e\.?|engineering\s+services|civil\s+eng|ae\b|aee\b|assistant\s+engineer)\b/i.test(lower)) {
    tags.push('B.Tech Civil / AE / AEE');
  }
  if (/\b(diploma|tpbo|overseer|junior\s+engineer|je\b)\b/i.test(lower)) {
    tags.push('Diploma Civil');
  }
  if (/\b(group[\s-]*(i|ii|iii|iv|1|2|3|4)|cgl|ntpc|ibps|clerk|po\b|si\b|sub[\s-]*inspector|degree|graduate|cse|capf|ward\s+officer)\b/i.test(lower)) {
    tags.push('Any Degree');
  }
  if (tags.length === 0) return 'VERIFY ON OFFICIAL PDF';
  return [...new Set(tags)].join(' / ');
}

function parseHtmlNotifications(html, baseUrl, portal) {
  const found = [];
  const seenLocal = new Set();
  const anchorRe = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = (match[1] || match[2] || match[3] || '').trim();
    const rawText = stripTags(match[4]);
    if (!rawText || rawText.length < 14 || rawText.length > 260) continue;
    if (NOISE_TITLE_RE.test(rawText)) continue;
    if (!rawHref || /^(javascript:|mailto:|tel:|#)/i.test(rawHref)) continue;

    // Look at nearby text window (row/list item context) for vacancies & dates
    const winStart = Math.max(0, match.index - 80);
    const winEnd = Math.min(html.length, match.index + match[0].length + 220);
    const context = stripTags(html.slice(winStart, winEnd));

    const combined = `${rawText} ${context}`;
    if (!RECRUITMENT_ACTION_RE.test(rawText)) continue;
    if (!TARGET_ROLE_RE.test(combined)) continue;

    let absUrl = baseUrl;
    try {
      absUrl = new URL(rawHref, baseUrl).toString();
    } catch {
      continue;
    }
    const id = makeNotifId(portal.key, rawText, absUrl);
    if (seenLocal.has(id)) continue;
    seenLocal.add(id);

    found.push({
      id,
      site: portal.key,
      department: portal.department,
      title: rawText.slice(0, 180),
      vacancies: extractFieldVacancies(combined),
      lastDate: extractFieldLastDate(combined),
      qualification: inferQualification(combined),
      url: absUrl,
    });
  }
  return found;
}

function parseJsonNotifications(jsonText, baseUrl, portal) {
  try {
    const payload = JSON.parse(jsonText);
    const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
    const found = [];
    for (const row of rows) {
      const rawTitle = decodeEntities(String(row?.headline || row?.title || row?.name || row?.content || ''));
      if (!rawTitle || rawTitle.length < 10) continue;
      if (!RECRUITMENT_ACTION_RE.test(rawTitle) && !TARGET_ROLE_RE.test(rawTitle)) continue;
      if (!TARGET_ROLE_RE.test(rawTitle) && !/notification|exam|recruitment|advt/i.test(rawTitle)) continue;

      const rel = String(row?.attachments?.[0]?.filePath || row?.url || row?.link || '');
      let absUrl = baseUrl;
      if (rel) {
        try {
          absUrl = new URL(rel, 'https://ssc.gov.in').toString();
        } catch {
          absUrl = 'https://ssc.gov.in';
        }
      }
      const id = makeNotifId(portal.key, rawTitle, absUrl);
      found.push({
        id,
        site: portal.key,
        department: portal.department,
        title: rawTitle.slice(0, 180),
        vacancies: extractFieldVacancies(rawTitle),
        lastDate: extractFieldLastDate(rawTitle),
        qualification: inferQualification(rawTitle),
        url: absUrl,
      });
    }
    return found;
  } catch {
    return [];
  }
}

async function fetchPortalWithFallback(portal) {
  const errors = [];
  for (const url of portal.urls) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SankalpPrepJobAlert/1.0; +https://github.com)',
          'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-IN,en;q=0.9',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        errors.push(`HTTP ${res.status}`);
        continue;
      }
      const contentType = res.headers.get('content-type') || '';
      const body = await res.text();
      if (!body || body.length < 40) {
        errors.push('empty response');
        continue;
      }
      const items = contentType.includes('application/json') || body.trim().startsWith('{')
        ? parseJsonNotifications(body, url, portal)
        : parseHtmlNotifications(body, url, portal);
      return { ok: true, site: portal.key, fetchedUrl: url, items };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cause = err && typeof err === 'object' && 'cause' in err && err.cause?.code ? ` (${err.cause.code})` : '';
      errors.push(`${msg.slice(0, 60)}${cause}`);
    }
  }
  return { ok: false, site: portal.key, error: errors[0] || 'connection failed', items: [] };
}

function formatJobAlertText({ ist, checkedSites, failedSites, newItems }) {
  const plainLines = [
    `SankalpPrep · Daily Govt Job Alert (${ist.dateKey} · 07:30 AM IST)`,
    'Filter: B.Tech Civil | AE/AEE | Diploma Civil | Any Degree',
    '',
  ];

  const htmlLines = [
    `<b>SankalpPrep · Daily Govt Job Alert</b>`,
    `<i>${escapeHtml(ist.dateKey)} · 07:30 AM IST · B.Tech Civil | AE/AEE | Diploma Civil | Any Degree</i>`,
    '',
  ];

  if (newItems.length === 0) {
    const noNewLine = `No new notification today. Checked: ${checkedSites.join(', ')}`;
    plainLines.push(noNewLine);
    htmlLines.push(escapeHtml(noNewLine));
  } else {
    plainLines.push(`Found ${newItems.length} NEW matching notification(s):`, '');
    htmlLines.push(`<b>Found ${newItems.length} NEW matching notification(s):</b>`, '');

    const shown = newItems.slice(0, 10);
    shown.forEach((item, idx) => {
      plainLines.push(
        `${idx + 1}. Post: ${item.title}`,
        `   Dept: ${item.department}`,
        `   Vacancies: ${item.vacancies}`,
        `   Last Date: ${item.lastDate}`,
        `   Qualification: ${item.qualification}`,
        `   Link: ${item.url}`,
        ''
      );
      htmlLines.push(
        `${idx + 1}. <b>Post:</b> ${escapeHtml(item.title)}`,
        `   Dept: ${escapeHtml(item.department)}`,
        `   Vacancies: ${escapeHtml(item.vacancies)} | Last Date: ${escapeHtml(item.lastDate)}`,
        `   Qualification: ${escapeHtml(item.qualification)}`,
        `   <a href="${escapeHtml(item.url)}">Official link</a>`,
        ''
      );
    });
    if (newItems.length > shown.length) {
      plainLines.push(`(+${newItems.length - shown.length} more saved to seen_notifications.json)`);
      htmlLines.push(`<i>(+${newItems.length - shown.length} more saved to seen_notifications.json)</i>`);
    }
    plainLines.push(`Checked: ${checkedSites.join(', ')}`);
    htmlLines.push(`<i>Checked: ${escapeHtml(checkedSites.join(', '))}</i>`);
  }

  if (failedSites.length > 0) {
    const failSummary = failedSites.map((f) => `${f.site} (${f.error})`).join('; ');
    plainLines.push('', `Failed to load: ${failSummary}`);
    htmlLines.push('', `<b>Failed to load:</b> ${escapeHtml(failSummary)}`);
  }

  return {
    plainMessage: plainLines.join('\n').trim(),
    htmlMessage: htmlLines.join('\n').trim(),
  };
}

async function runJobAlertMode({ botToken, chatId, dryRun, writeDry, ist }) {
  console.log(`Running plain-HTTP Daily Govt Job Alert (${ist.dateKey} · ${ist.label}) — ZERO Gemini calls...`);
  const seenState = readJsonSafe(SEEN_FILE, {
    lastCheckedAt: null,
    lastStatus: null,
    lastFailedSites: [],
    checkedSites: OFFICIAL_PORTALS.map((p) => p.key),
    seen: [],
  });
  const seenArr = Array.isArray(seenState.seen) ? seenState.seen : [];
  const seenIds = new Set(seenArr.map((x) => x.id));

  const results = await Promise.all(OFFICIAL_PORTALS.map((portal) => fetchPortalWithFallback(portal)));
  const checkedSites = OFFICIAL_PORTALS.map((p) => p.key);
  const failedSites = results.filter((r) => !r.ok).map((r) => ({ site: r.site, error: r.error }));

  const newItems = [];
  const newlyAddedIds = new Set();
  for (const r of results) {
    if (!r.ok) continue;
    for (const item of r.items) {
      if (seenIds.has(item.id) || newlyAddedIds.has(item.id)) continue;
      newlyAddedIds.add(item.id);
      newItems.push(item);
    }
  }

  const { plainMessage, htmlMessage } = formatJobAlertText({
    ist,
    checkedSites,
    failedSites,
    newItems,
  });

  if (dryRun) {
    console.log('=== DRY RUN JOB ALERT ===');
    console.log(plainMessage);
    console.log(`DRY RUN OK (JOB ALERT): ok=${results.length - failedSites.length}/${results.length}, failed=${failedSites.length}, newItems=${newItems.length}`);
    if (!writeDry) return;
  } else {
    // Telegram hard cap is 4096 chars per message
    const safeHtml = htmlMessage.length > 4000 ? `${htmlMessage.slice(0, 3990)}...` : htmlMessage;
    await telegramCall(botToken, 'sendMessage', {
      chat_id: chatId,
      text: safeHtml,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    console.log(`Sent Job Alert (new=${newItems.length}, failed=${failedSites.length}/${results.length}) to Telegram.`);
  }

  const nowIso = new Date().toISOString();
  const nextSeen = [
    ...seenArr,
    ...newItems.map((item) => ({ ...item, firstSeenAt: nowIso })),
  ].slice(-500);

  writeJsonAtomic(SEEN_FILE, {
    lastCheckedAt: nowIso,
    lastStatus: newItems.length > 0 ? `Sent ${newItems.length} new notice(s)` : 'No new notification today',
    lastFailedSites: failedSites,
    checkedSites,
    seen: nextSeen,
  });
  console.log(`Updated seen_notifications.json (total seen=${nextSeen.length}).`);
}

async function main() {
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  const forceSend = process.env.FORCE_SEND === '1' || process.env.FORCE_SEND === 'true';
  const dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';
  const writeDry = process.env.WRITE_DRY === '1' || process.env.WRITE_DRY === 'true';
  const jobAlertMode = process.env.JOB_ALERT_MODE === '1' || process.env.JOB_ALERT_MODE === 'true';

  if (!dryRun && (!botToken || !chatId)) {
    throw new Error('Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID secret.');
  }

  const ist = getIstClock();
  if (jobAlertMode) {
    await runJobAlertMode({ botToken, chatId, dryRun, writeDry, ist });
    return;
  }
  await runStudyCapsuleMode({ apiKey: geminiKey, botToken, chatId, dryRun, writeDry, forceSend, ist });
}

export { getSlotId, shouldSkipSlot, buildFallbackCapsule, FALLBACK_MCQS, telegramCall, telegramRetryDelayMs, questionHash, formatCapsuleMessages, getIstClock };
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((err) => {
    console.error('Hourly Telegram Bot failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
