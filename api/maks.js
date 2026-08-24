const OPENAI_URL = 'https://api.openai.com/v1/responses';

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function buildPrompt(message, context) {
  return [
    'You are MAKS, the interactive intelligence layer of Smart Academic Planner.',
    'Be concise, helpful, and student-friendly. Use the planner context when relevant.',
    'You may suggest planner actions, but only use actions that are safe and directly supported by the action schema below.',
    '',
    'Return ONLY valid JSON with this exact top-level shape:',
    '{"reply":"string","actions":[]}',
    '',
    'Allowed actions:',
    '- {"type":"create_task","task":{"id":number,"name":"string","completed":false,"due":"YYYY-MM-DD"}}',
    '- {"type":"update_task","id":number,"changes":{...}}',
    '- {"type":"complete_task","id":number}',
    '- {"type":"delete_task","id":number}',
    '- {"type":"open_section","section":"settings|modify|gmail|today|quiz|tasks|trivia|calendar"}',
    '- {"type":"navigate_calendar","date":"YYYY-MM-DD"}',
    '- {"type":"start_quiz"}',
    'Use an empty actions array when no action is needed.',
    'Do not invent task IDs or schedule information.',
    '',
    `USER MESSAGE:\n${String(message || '')}`,
    '',
    `PLANNER CONTEXT:\n${JSON.stringify(context || {})}`
  ].join('\n');
}

function extractJson(text) {
  const raw = String(text || '').trim();
  try { return JSON.parse(raw); } catch (_) {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1]); } catch (_) {}
  }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)); } catch (_) {}
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    return json(res, 204, {});
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });

  const key = process.env.OPENAI_API_KEY;
  if (!key) return json(res, 503, {
    error: 'MAKS AI is not configured yet. Add OPENAI_API_KEY in your Vercel project environment variables.'
  });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const message = String(body.message || '').trim();
    if (!message) return json(res, 400, { error: 'Message is required.' });

    const model = process.env.OPENAI_MODEL || 'gpt-5.6-luna';
    const upstream = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({
        model,
        input: buildPrompt(message, body.context),
        max_output_tokens: 900
      })
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      const detail = data?.error?.message || `OpenAI API returned HTTP ${upstream.status}`;
      return json(res, 502, { error: detail });
    }

    const parsed = extractJson(data?.output_text);
    if (!parsed || typeof parsed.reply !== 'string') {
      return json(res, 502, { error: 'MAKS received an invalid AI response.' });
    }

    const actions = Array.isArray(parsed.actions) ? parsed.actions : [];
    return json(res, 200, { reply: parsed.reply, actions });
  } catch (error) {
    console.error('MAKS API error:', error);
    return json(res, 500, { error: error?.message || 'Unexpected server error.' });
  }
};
