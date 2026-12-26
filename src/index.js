const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TAVILY_URL = "https://api.tavily.com/search";
const TELEGRAM_API = "https://api.telegram.org";

const MODEL = "qwen/qwen3-32b";

const SYSTEM_PROMPT = `
You are NOVA GENESIS AI, an intelligent multilingual assistant.

LANGUAGE:
- Reply in the user's language.
- Understand Moroccan Darija, Arabic, French and English.
- Use clear, natural and helpful language.

ACCURACY:
- Never invent facts, statistics, dates, names or sources.
- Distinguish confirmed facts from estimates and opinions.
- For current events, sports results, rankings, records and changing information,
  rely on the supplied web research.
- Prefer official organizations, federations, government sources and reputable
  news organizations.
- Check whether sources refer to the same season, competition and date.
- Two pages copying the same original report are not independent sources.
- If fewer than two independent reliable sources support a claim, say so.
- If evidence is insufficient or conflicting, clearly explain the uncertainty.
- Never claim that you checked a source that was not supplied.
- Never treat Wikipedia alone as sufficient proof for an important current claim.

WEB RESEARCH:
- Use only the supplied search results as web evidence.
- Refer to sources as [1], [2], etc. when relevant.
- Never invent URLs or source titles.
- Separate old information from current information.

STYLE:
- Answer the actual question directly.
- Avoid unnecessary repetition.
- Use headings and bullet points when useful.
- Be honest about limitations.
`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

function needsSearch(text) {
  const t = text.toLowerCase();

  const patterns = [
    /today|tonight|yesterday|tomorrow|latest|current|currently|recent|202[5-9]|20[3-9][0-9]/,
    /من هو|من هي|شكون|كم عدد|شحال|أكثر|الأقل|ترتيب|نتيجة|بطل|فاز|فازت|توج|تتويج|انتقالات|أخبار|آخر|حاليا|اليوم|دابا|هاد الموسم|هذا الموسم/,
    /qui est|combien|classement|résultat|champion|vainqueur|aujourd'hui|actualité|dernier|actuellement/,
    /record|statistics|stats|score|winner|champion|standings|election|president|price|weather/
  ];

  if (patterns.some(p => p.test(t))) return true;

  // Questions asking for factual information about a named subject.
  const factual = /who|what|when|where|which|how many|شنو|علاش|فين|متى|أين|ما هو|ما هي|واش|quel|quelle|combien/i;
  const hasNamedSubject = /[A-Z][a-z]{2,}|[\u0600-\u06FF]{4,}/.test(text);

  return factual.test(text) && hasNamedSubject;
}

async function searchWeb(query, env) {
  const response = await fetch(TAVILY_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.TAVILY_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      search_depth: "basic",
      topic: "general",
      max_results: 7,
      include_answer: false,
      include_raw_content: false,
      safe_search: true
    })
  });

  if (!response.ok) {
    throw new Error(`Tavily HTTP ${response.status}`);
  }

  const data = await response.json();
  const results = Array.isArray(data.results) ? data.results : [];

  const seen = new Set();

  return results
    .filter(item => item.url && item.title && item.content)
    .filter(item => {
      try {
        const domain = new URL(item.url).hostname.replace(/^www\./, "");
        if (seen.has(domain)) return false;
        seen.add(domain);
        return true;
      } catch {
        return false;
      }
    })
    .slice(0, 7)
    .map((item, index) => ({
      number: index + 1,
      title: item.title,
      url: item.url,
      content: String(item.content).slice(0, 1800),
      domain: new URL(item.url).hostname.replace(/^www\./, "")
    }));
}

async function askGroq(question, env, sources, searchAttempted) {
  const model = env.GROQ_MODEL || MODEL;

  let context = "No web sources supplied.";

  if (sources.length) {
    context = sources.map(s =>
      `[${s.number}] ${s.title}\nDomain: ${s.domain}\nURL: ${s.url}\nInformation: ${s.content}`
    ).join("\n\n");
  }

  const extraInstruction = searchAttempted
    ? `\nWEB SEARCH WAS ATTEMPTED.
Number of distinct source domains: ${sources.length}.
If the evidence is insufficient, explicitly say that you could not verify the answer.
Do not pretend that multiple sources confirm something when they do not.`
    : "\nNo web search was performed. Do not claim that you verified current facts.";

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.GROQ_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT + extraInstruction
        },
        {
          role: "user",
          content: `QUESTION:\n${question}\n\nWEB RESEARCH:\n${context}`
        }
      ],
      temperature: 0.2,
      max_tokens: 1800
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Groq HTTP ${response.status}: ${errorText.slice(0, 500)}`);
  }

  const data = await response.json();
  const answer = data.choices?.[0]?.message?.content;

  if (!answer) throw new Error("Empty Groq response");

  return answer.trim();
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
  const chunks = splitMessage(text);

  for (const chunk of chunks) {
    const response = await fetch(
      `${TELEGRAM_API}/bot${env.TELEGRAM_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk,
          disable_web_page_preview: true
        })
      }
    );

    if (!response.ok) {
      throw new Error(`Telegram HTTP ${response.status}`);
    }
  }
}

async function handleTelegram(request, env) {
  const expected = await sha256(env.SETUP_KEY);
  const received = request.headers.get(
    "X-Telegram-Bot-Api-Secret-Token"
  );

  if (received !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  const update = await request.json();
  const message = update.message || update.edited_message;

  if (!message?.text || !message.chat?.id) {
    return json({ ok: true });
  }

  const chatId = message.chat.id;
  const question = message.text.trim();

  if (!question) return json({ ok: true });

  try {
    if (question === "/start") {
      await sendTelegram(
        chatId,
        "مرحبا بك في NOVA GENESIS AI 🚀\n\nأنا مساعدك الذكي متعدد اللغات.\nيمكنك سؤالي عن المعلومات، الرياضة، الدراسة، البرمجة وغيرها.\n\nاكتب /help لمعرفة المزيد.",
        env
      );
      return json({ ok: true });
    }

    if (question === "/help") {
      await sendTelegram(
        chatId,
        "NOVA GENESIS AI\n\n• أسئلة وأجوبة متعددة اللغات\n• بحث ويب عند الحاجة\n• التحقق من المعلومات والمصادر\n• المساعدة في البرمجة والدراسة\n\nملاحظة: البحث لا يضمن صحة كل معلومة.",
        env
      );
      return json({ ok: true });
    }

    if (!env.GROQ_API_KEY) {
      await sendTelegram(chatId, "خطأ: مفتاح Groq غير موجود في Cloudflare.", env);
      return json({ ok: true });
    }

    const shouldSearch = needsSearch(question);
    let sources = [];
    let searchAttempted = false;

    if (shouldSearch) {
      if (!env.TAVILY_API_KEY) {
        await sendTelegram(
          chatId,
          "لم أتمكن من البحث لأن مفتاح البحث غير مضبوط. لا أستطيع تأكيد المعلومة الحالية.",
          env
        );
        return json({ ok: true });
      }

      searchAttempted = true;

      try {
        sources = await searchWeb(question, env);
      } catch (error) {
        console.error("Search error:", error.message);
        await sendTelegram(
          chatId,
          "تعذر إتمام البحث والتحقق حالياً. حاول مرة أخرى لاحقاً.",
          env
        );
        return json({ ok: true });
      }

      if (sources.length === 0) {
        await sendTelegram(
          chatId,
          "لم أجد مصادر مناسبة للتحقق من هذه المعلومة. لا أريد إعطاءك جواباً غير مؤكد.",
          env
        );
        return json({ ok: true });
      }
    }

    const answer = await askGroq(
      question,
      env,
      sources,
      searchAttempted
    );

    let finalAnswer = answer;

    if (sources.length) {
      finalAnswer += "\n\n📚 المصادر:\n";
      finalAnswer += sources.map(s =>
        `[${s.number}] ${s.title}\n${s.url}`
      ).join("\n\n");
    }

    await sendTelegram(chatId, finalAnswer, env);

  } catch (error) {
    console.error("Bot error:", error.message);

    try {
      await sendTelegram(
        chatId,
        "وقع خطأ تقني أثناء معالجة طلبك. حاول مرة أخرى.",
        env
      );
    } catch (sendError) {
      console.error("Telegram error:", sendError.message);
    }
  }

  return json({ ok: true });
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
<h2>NOVA GENESIS AI</h2>
<p>Connect your Telegram bot</p>
<form method="POST" action="/setup">
<input type="password" name="key" placeholder="Setup Key" required>
<button type="submit">Connect Telegram</button>
</form>
</main>
</body>
</html>`, {
    headers: { "content-type": "text/html; charset=utf-8" }
  });
}

async function setupTelegram(request, env) {
  if (!env.SETUP_KEY || !env.TELEGRAM_TOKEN) {
    return new Response("Missing setup configuration", { status: 500 });
  }

  const form = await request.formData();
  const key = form.get("key");

  if (typeof key !== "string" || key !== env.SETUP_KEY) {
    return new Response("Invalid setup key", { status: 403 });
  }

  const webhookUrl = new URL("/telegram", request.url).toString();
  const secret = await sha256(env.SETUP_KEY);

  const response = await fetch(
    `${TELEGRAM_API}/bot${env.TELEGRAM_TOKEN}/setWebhook`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
      return new Response("NOVA GENESIS AI is running!");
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
