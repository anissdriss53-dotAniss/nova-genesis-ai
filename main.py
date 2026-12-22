import os
from telegram import Update
from telegram.ext import (
    Application,
    CommandHandler,
    MessageHandler,
    ContextTypes,
    filters
)

TOKEN = os.getenv("TELEGRAM_TOKEN")


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "🧠 مرحباً بك في NOVA GENESIS AI!\n\n"
        "أنا مساعدك الذكي الهجين.\n"
        "🚀 جاري تجهيز أنظمتي الذكية..."
    )


async def help_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "📚 NOVA GENESIS AI\n\n"
        "/start - البداية\n"
        "/help - المساعدة\n"
        "/about - معلومات عن البوت"
    )


async def about(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "NOVA GENESIS AI 🧠\n"
        "Hybrid Artificial Intelligence."
    )


async def chat(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "💡 توصلت برسالتك!\n"
        "محرك الذكاء الاصطناعي سيتم ربطه في الخطوة القادمة."
    )


def main():
    if not TOKEN:
        raise RuntimeError("TELEGRAM_TOKEN is missing")

    app = Application.builder().token(TOKEN).build()

    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("help", help_command))
    app.add_handler(CommandHandler("about", about))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, chat))

    app.run_polling()


if __name__ == "__main__":
    main()
