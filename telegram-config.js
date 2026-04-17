import 'dotenv/config';

function readRequiredEnv(name) {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`[TelegramConfig] Variavel obrigatoria ausente: ${name}`);
  }

  return value;
}

export const telegramConfig = {
  botToken: readRequiredEnv('TELEGRAM_BOT_TOKEN'),
  adminChatId: readRequiredEnv('TELEGRAM_ADMIN_CHAT_ID')
};
