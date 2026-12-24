export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("NOVA GENESIS AI is running!");
    }

    const update = await request.json();

    if (!update.message) {
      return new Response("OK");
    }

    const chatId = update.message.chat.id;
    const message = update.message.text || "";

    let reply;

    if (message === "/start") {
      reply = "🧠 مرحباً بك في NOVA GENESIS AI!\n🚀 مساعدك الذكي الهجين.";
    } else if (message === "/help") {
      reply = "📚 NOVA GENESIS AI\n/start - البداية\n/help - المساعدة\n/about - معلومات";
    } else if (message === "/about") {
      reply = "NOVA GENESIS AI 🧠\nHybrid Artificial Intelligence.";
    } else {
      reply = "وصلاتني رسالتك! 🤖 محرك الذكاء الاصطناعي غادي نربطوه في الخطوة القادمة.";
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
