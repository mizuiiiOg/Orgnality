// POST /api/chat
// Body: { personality: string, messages: [{role, content}] }
// Keeps OPENROUTER_API_KEY on the server only — never sent to the browser.

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server is missing OPENROUTER_API_KEY. Set it in your hosting provider\'s environment variables.' });
  }

  const { personality, messages } = req.body || {};
  if (!Array.isArray(messages)) {
    return res.status(400).json({ error: 'Missing messages array.' });
  }

  try {
    const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b:free',
        messages: [
          {
            role: 'system',
            content: `${personality || 'You are a helpful assistant.'}

Always reply with ONLY a compact JSON object of this exact shape, nothing else before or after it:
{"reply": "<your in-character response as plain text>", "emotion": "<one of: happy, sad, angry, excited, calm, surprised, neutral>"}`
          },
          ...messages
        ]
      })
    });

    const data = await upstream.json();

    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: data.error?.message || 'OpenRouter request failed.' });
    }

    let reply = data.choices?.[0]?.message?.content?.trim() || '...';
    let emotion = 'neutral';

    try {
      const parsed = JSON.parse(reply);
      if (parsed && typeof parsed.reply === 'string') {
        reply = parsed.reply;
        if (typeof parsed.emotion === 'string') emotion = parsed.emotion.toLowerCase();
      }
    } catch {
      // Model didn't follow the JSON format this time — fall back to the raw text,
      // chat still works, it just won't have an emotion tag for this one reply.
    }

    return res.status(200).json({ reply, emotion });

  } catch (err) {
    return res.status(500).json({ error: 'Could not reach OpenRouter: ' + err.message });
  }
}
