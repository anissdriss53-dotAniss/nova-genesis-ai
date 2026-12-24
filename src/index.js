async function makeSecret(key) {
  const data = new TextEncoder().encode(key);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response("NOVA GENESIS AI is running!");
    }

    if (url.pathname === "/setup" && request.method === "GET") {
      return new Response(`
        <h2>NOVA GENESIS AI Setup</h2>
        <input id="key" type="password" placeholder="Setup key">
        <button onclick="setup()">Connect Telegram</button>
        <p id="result"></p>
        <script>
          async function setup() {
            const key = document.getElementById("key").value;
            const r = await fetch("/setup", {
              method: "POST",
              headers: {"Content-Type": "application/json"},
              body: JSON.stringify({key})
            });
            document.getElementById("result").textContent = await r.text();
          }
        </script>
      `, { headers: { "Content-Type": "text/html" } });
    }

    if (url.pathname === "/setup" && request.method === "POST") {
      const body = await request.json();

      if (!env.SETUP_KEY || body.key !== env.SETUP_KEY) {
        return new Response("Unauthorized", { status: 401 });
      }

      const secret = await makeSecret(env.SETUP_KEY);

      const result = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/setWebhook`,
        {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({
            url: `${url.origin}/telegram`,
            secret_token: secret
          })
        }
      );

      return new Response(await result.text());
    }

    if (url.pathname === "/telegram" && request.method === "POST") {
      const secret = await makeSecret(env.SETUP_KEY);

      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) {
        return new Response("Unauthorized", { status: 401 });
      }

      const update = await request.json();
      const message = update.message;

      if (!message?.chat?.id) return new Response("OK");

      const chatId = message.chat.id;
      const text = message.text || "";

      let reply;

      if (text === "/start") {
        reply = "🧠 مرحباً بك في NOVA GENESIS AI!";
      } else if (text === "/help") {
        reply = "📚 NOVA GENESIS AI\n/start - البداية\n/help - المساعدة";
      } else {
        reply = "وصلاتني رسالتك! 🤖 محرك الذكاء الاصطناعي قيد التطوير.";
      }

      await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({chat_id: chatId, text: reply})
        }
      );

      return new Response("OK");
    }

    return new Response("Not found", { status: 404 });
  }
};
