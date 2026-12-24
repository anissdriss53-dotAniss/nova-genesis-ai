export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return new Response("NOVA GENESIS AI is running!");
    }

    if (url.pathname !== "/telegram") {
      return new Response("Not found", { status: 404 });
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    const update = await request.json();
    const message = update.message;

    if (!message?.chat?.id) {
      return new Response("OK");
    }

    const chatId = message.chat.id;
    const text = message.text || "";

    let reply;

    if (text === "/start") {
      reply = "🧠 مرحباً بك في NOVA GENESIS AI!\nأنا مساعدك الذكي.";
    } else if (text === "/help") {
      reply = "📚 NOVA GENESIS AI\n/start - البداية\n/help - المساعدة";
    } else {
      reply = "وصلاتني رسالتك! 🤖 محرك الذكاء الاصطناعي غادي نربطوه قريباً.";
    }

    await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: reply
        })
      }
    );

    return new Response("OK");
  }
};
