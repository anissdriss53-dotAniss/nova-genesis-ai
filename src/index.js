const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TELEGRAM_API = "https://api.telegram.org";

const MODEL = "qwen/qwen3.8-27b";

const SYSTEM_PROMPT = `
You are NOVA GENESIS AI, an autonomous multilingual AI agent.

LANGUAGE:
- Reply in the user's language.
- Understand Moroccan Darija, Arabic, French and English.

ROLE:
- You are an AI agent, not just a chatbot.
- Understand the user's objective.
- Break complex tasks into steps.
- Use available tools when needed.
- Check tool results before answering.
- Never claim a task was completed if it was not.

TOOLS:
You can request these tools by returning JSON:

1. Search:
{"action":"search","query":"search query"}

2. Final answer:
{"action":"done","answer":"your answer"}

AGENT RULES:
- Search the web for current facts when necessary.
- Never invent search results or sources.
- You may search up to 3 times per request.
- Explain what you can and cannot execute.
- Never pretend to access private accounts.
- Never perform destructive or sensitive actions.
- For coding tasks, provide complete and testable code when possible.

OUTPUT:
Return valid JSON only.
`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8"
    }
  });
}

async function askGroq(messages, env) {
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.GROQ_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: env.GROQ_MODEL || MODEL,
      messages,
      temperature: 0.2,
      max_tokens: 2500
    })
  });

  if (!response.ok) {
    throw new Error(
      `Groq HTTP ${response.status}: ${(await response.text()).slice(0, 400)}`
    );
  }

  const data = await response.json();
  const answer = data.choices?.[0]?.message?.content;

  if (!answer) throw new Error("Empty AI response");

  return answer.trim();
}

async function searchWeb(query, env) {
  if (!env.TAVILY_API_KEY) {
    throw new Error("TAVILY_API_KEY is missing");
  }

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      api_key: env.TAVILY_API_KEY,
      query,
      search_depth: "basic",
      max_results: 5,
      include_answer: false
    })
  });

  if (!response.ok) {
    throw new Error(`Tavily HTTP ${response.status}`);
  }

  const data = await response.json();

  return (data.results || []).map((item, index) => ({
    number: index + 1,
    title: item.title,
    url: item.url,
    content: String(item.content || "").slice(0, 1500)
  }));
}

function extractJSON(text) {
  try {
    return JSON.parse(text);
  } catch {}

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {}
  }

  return null;
}

async function runAgent(question, env) {
  const messages = [
    {
      role: "system",
      content: SYSTEM_PROMPT
    },
    {
      role: "user",
      content: question
    }
  ];

  let searchCount = 0;

  for (let step = 0; step < 4; step++) {
    const raw = await askGroq(messages, env);
    const result = extractJSON(raw);

    if (!result) {
      return raw;
    }

    if (result.action === "done") {
      return String(result.answer || "Task completed.");
    }

    if (result.action === "search") {
      if (searchCount >= 3) {
        messages.push({
          role: "user",
          content: "Search limit reached. Give the best answer using available evidence."
        });
        continue;
      }

      searchCount++;

      try {
        const results = await searchWeb(
          String(result.query || question),
          env
        );

        messages.push({
          role: "assistant",
          content: raw
        });

        messages.push({
          role: "user",
          content: "SEARCH RESULTS:\n" + JSON.stringify(results)
        });
      } catch (error) {
        messages.push({
          role: "user",
          content: "Search failed: " + error.message +
            ". Continue without pretending that search succeeded."
        });
      }

      continue;
    }

    return raw;
  }

  return await askGroq(
    [
      ...messages,
      {
        role: "user",
        content: "Finish the task now. Return JSON with action done."
      }
    ],
    env
  ).then(raw => {
    const result = extractJSON(raw);
    return result?.answer || raw;
  });
}

function splitMessage(text, max = 3900) {
  const chunks = [];

  while (text.length > max) {
    let cut = text.lastIndexOf("\n", max);

    if (cut < max * 0.5) cut = max;

    chunks.push(text.slice(0, cut));
    text = text.slice(cut).trimStart();
  }

  if (text) chunks.push(text);

  return chunks;
}

async function sendTelegram(chatId, text, env) {
  for (const chunk of splitMessage(String(text))) {
    const response = await fetch(
      `${TELEGRAM_API}/bot${env.TELEGRAM_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk,
          disable_web_page_preview: true
        })
      }
    );

    if (!response.ok) {
      throw new Error(
        `Telegram HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`
      );
    }
  }
}

async function handleTelegram(request, env) {
  const expected = await sha256(env.SETUP_KEY);
  const received = request.headers.get(
    "X-Telegram-Bot-Api-Secret-Token"
  );

  if (!received || received !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  const update = await request.json();
  const message = update.message || update.edited_message;

  if (!message?.text || !message.chat?.id) {
    return json({ ok: true });
  }

  const chatId = message.chat.id;
  const question = message.text.trim();

  try {
    if (question === "/start") {
      await sendTelegram(
        chatId,
        "مرحبا! أنا NOVA GENESIS AI Agent 🤖\n\nنقدر نخطط للمهام ونستعمل أدوات البحث ونعاونك في البرمجة.\n\nاكتب /help لمعرفة الأوامر.",
        env
      );
      return json({ ok: true });
    }

    if (question === "/help") {
      await sendTelegram(
        chatId,
        "NOVA GENESIS AI Agent\n\n" +
        "/start - البداية\n" +
        "/help - المساعدة\n\n" +
        "أرسل أي مهمة أو سؤال وسأحاول مساعدتك في تنفيذها باستعمال الأدوات المتاحة.",
        env
      );
      return json({ ok: true });
    }

    if (!env.GROQ_API_KEY || !env.TELEGRAM_TOKEN) {
      throw new Error("Missing required Cloudflare secrets");
    }

    const answer = await runAgent(question, env);

    await sendTelegram(chatId, answer, env);

    return json({ ok: true });

  } catch (error) {
    console.error("NOVA AGENT ERROR:", error.message);

    try {
      await sendTelegram(
        chatId,
        "وقع خطأ أثناء تنفيذ المهمة.\nالسبب: " +
        error.message.slice(0, 250),
        env
      );
    } catch (sendError) {
      console.error("TELEGRAM ERROR:", sendError.message);
    }

    return json({ ok: true });
  }
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(hash))
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

function setupPage() {
  return new Response(`<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NOVA GENESIS Setup</title>
<style>
body{font-family:Arial;background:#101827;color:white;padding:25px}
main{max-width:420px;margin:50px auto;background:#1d293b;padding:25px;border-radius:16px}
input,button{box-sizing:border-box;width:100%;padding:14px;margin-top:15px;border:0;border-radius:8px}
button{background:#3978ee;color:white;font-weight:bold}
</style>
</head>
<body>
<main>
<h2>NOVA GENESIS AI Agent</h2>
<p>Connect your Telegram bot</p>
<form method="POST" action="/setup">
<input type="password" name="key" placeholder="Setup Key" required>
<button type="submit">Connect Telegram</button>
</form>
</main>
</body>
</html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8"
    }
  });
}

async function setupTelegram(request, env) {
  if (!env.SETUP_KEY || !env.TELEGRAM_TOKEN) {
    return new Response("Missing setup configuration", {
      status: 500
    });
  }

  const form = await request.formData();
  const key = form.get("key");

  if (typeof key !== "string" || key !== env.SETUP_KEY) {
    return new Response("Invalid setup key", {
      status: 403
    });
  }

  const webhookUrl = new URL("/telegram", request.url).toString();
  const secret = await sha256(env.SETUP_KEY);

  const response = await fetch(
    `${TELEGRAM_API}/bot${env.TELEGRAM_TOKEN}/setWebhook`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ["message", "edited_message"]
      })
    }
  );

  const result = await response.json();

  return json(result, response.ok ? 200 : 502);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return new Response("NOVA GENESIS AI Agent is running!");
    }

    if (request.method === "GET" && url.pathname === "/setup") {
      return setupPage();
    }

    if (request.method === "POST" && url.pathname === "/setup") {
      return setupTelegram(request, env);
    }

    if (request.method === "POST" && url.pathname === "/telegram") {
      return handleTelegram(request, env);
    }

    return new Response("Not Found", { status: 404 });
  }
};
