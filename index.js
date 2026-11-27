

const TelegramBot = require("node-telegram-bot-api");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID || "");
const DATA_DIR = process.env.DATA_DIR || "./data";

if (!TOKEN || !ADMIN_ID) {
  throw new Error("BOT_TOKEN සහ ADMIN_ID අවශ්‍යයි");
}

fs.mkdirSync(DATA_DIR, { recursive: true });

const PRODUCTS_FILE = path.join(DATA_DIR, "videos.json");
const PAYMENTS_FILE = path.join(DATA_DIR, "payments.json");

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function saveJSON(file, data) {
  const temp = file + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  fs.renameSync(temp, file);
}

let products = readJSON(PRODUCTS_FILE, []);
let payments = readJSON(PAYMENTS_FILE, []);
const sessions = new Map();

const bot = new TelegramBot(TOKEN, { polling: true });

const isAdmin = (id) => String(id) === ADMIN_ID;

bot.onText(/^\/start$/, async (msg) => {
  const chatId = msg.chat.id;

  await bot.sendMessage(
    chatId,
    "❤️ සාදරයෙන් පිළිගනිමු!\n\n🎬 කැමති වීඩියෝව තෝරන්න.\n⭐ Telegram Stars මගින් ගෙවා ලබාගන්න."
  );

  if (products.length === 0) {
    return bot.sendMessage(chatId, "දැනට වීඩියෝ නැත.");
  }

  for (const p of products) {
    await bot.sendMessage(
      chatId,
      `🎬 ${p.title}\n⭐ මිල: ${p.price} Stars`,
      {
        reply_markup: {
          inline_keyboard: [[
            {
              text: `⭐ Buy ${p.price} Stars`,
              callback_data: `buy_${p.id}`
            }
          ]]
        }
      }
    );
  }
});

bot.onText(/^\/admin$/, (msg) => {
  if (!isAdmin(msg.from.id)) return;

  bot.sendMessage(msg.chat.id, "🛠 Admin Panel", {
    reply_markup: {
      keyboard: [
        [{ text: "/addvideo" }, { text: "/list" }],
        [{ text: "/help" }]
      ],
      resize_keyboard: true
    }
  });
});

bot.onText(/^\/help$/, (msg) => {
  if (!isAdmin(msg.from.id)) return;

  bot.sendMessage(
    msg.chat.id,
    "/addvideo - වීඩියෝ එකතු කරන්න\n" +
    "/list - වීඩියෝ ලැයිස්තුව\n" +
    "/delete ID - වීඩියෝ ඉවත් කරන්න\n" +
    "/cancel - ක්‍රියාව අවලංගු කරන්න"
  );
});

bot.onText(/^\/addvideo$/, (msg) => {
  if (!isAdmin(msg.from.id)) return;

  sessions.set(msg.from.id, { step: "video" });
  bot.sendMessage(msg.chat.id, "🎬 දැන් විකිණීමට අවශ්‍ය වීඩියෝව එවන්න.");
});

bot.onText(/^\/list$/, (msg) => {
  if (!isAdmin(msg.from.id)) return;

  if (!products.length) {
    return bot.sendMessage(msg.chat.id, "වීඩියෝ නැත.");
  }

  const list = products.map(p =>
    `ID: ${p.id}\n🎬 ${p.title}\n⭐ ${p.price} Stars`
  ).join("\n\n");

  bot.sendMessage(msg.chat.id, list);
});

bot.onText(/^\/delete_(\d+)$/, (msg, match) => {
  if (!isAdmin(msg.from.id)) return;

  const id = Number(match[1]);
  products = products.filter(p => p.id !== id);
  saveJSON(PRODUCTS_FILE, products);

  bot.sendMessage(msg.chat.id, "වීඩියෝව ඉවත් කළා.");
});

bot.onText(/^\/cancel$/, (msg) => {
  if (!isAdmin(msg.from.id)) return;

  sessions.delete(msg.from.id);
  bot.sendMessage(msg.chat.id, "අවලංගු කළා.");
});

bot.on("message", async (msg) => {
  if (!msg.from || !isAdmin(msg.from.id)) return;

  const session = sessions.get(msg.from.id);
  if (!session || msg.text?.startsWith("/")) return;

  try {
    if (session.step === "video") {
      if (!msg.video) {
        return bot.sendMessage(msg.chat.id, "කරුණාකර Video එකක් එවන්න.");
      }

      session.file_id = msg.video.file_id;
      session.step = "title";
      return bot.sendMessage(msg.chat.id, "වීඩියෝවේ නම එවන්න.");
    }

    if (session.step === "title") {
      if (!msg.text || msg.text.length > 32) {
        return bot.sendMessage(msg.chat.id, "නම අකුරු 32කට අඩුවෙන් එවන්න.");
      }

      session.title = msg.text;
      session.step = "price";
      return bot.sendMessage(msg.chat.id, "⭐ මිල Stars ගණනින් එවන්න. උදා: 50");
    }

    if (session.step === "price") {
      const price = Number(msg.text);

      if (!Number.isSafeInteger(price) || price < 1) {
        return bot.sendMessage(msg.chat.id, "නිවැරදි Stars ගණනක් එවන්න.");
      }

      const product = {
        id: Date.now(),
        title: session.title,
        file_id: session.file_id,
        price
      };

      products.push(product);
      saveJSON(PRODUCTS_FILE, products);
      sessions.delete(msg.from.id);

      return bot.sendMessage(
        msg.chat.id,
        `✅ වීඩියෝව එකතු කළා!\n\n🎬 ${product.title}\n⭐ ${price} Stars\nID: ${product.id}`
      );
    }
  } catch (error) {
    console.error(error);
    bot.sendMessage(msg.chat.id, "දෝෂයක් ඇති වුණා.");
  }
});

bot.on("callback_query", async (query) => {
  const chatId = query.message.chat.id;
  const userId = query.from.id;

  if (!query.data.startsWith("buy_")) return;

  const id = Number(query.data.replace("buy_", ""));
  const product = products.find(p => p.id === id);

  if (!product) {
    return bot.answerCallbackQuery(query.id, {
      text: "මෙම වීඩියෝව දැන් ලබාගත නොහැකියි."
    });
  }

  const payload = `${product.id}:${userId}:${crypto.randomUUID()}`;

  try {
    await bot.sendInvoice(
      chatId,
      product.title,
      "❤️ ඔබ තෝරාගත් වීඩියෝව ලබාගන්න.",
      payload,
      "",
      "XTR",
      [{ label: product.title, amount: product.price }]
    );

    await bot.answerCallbackQuery(query.id);
  } catch (error) {
    console.error(error);
    await bot.answerCallbackQuery(query.id, {
      text: "Payment එක ආරම්භ කිරීමට නොහැකි වුණා."
    });
  }
});

bot.on("pre_checkout_query", async (query) => {
  try {
    const [id, userId] = query.invoice_payload.split(":");
    const product = products.find(p => p.id === Number(id));

    const valid =
      product &&
      String(query.from.id) === userId &&
      query.currency === "XTR" &&
      query.total_amount === product.price;

    await bot.answerPreCheckoutQuery(
      query.id,
      valid,
      valid ? {} : { error_message: "මෙම ඇණවුම තහවුරු කළ නොහැකියි." }
    );
  } catch (error) {
    console.error(error);
    await bot.answerPreCheckoutQuery(query.id, false, {
      error_message: "කරුණාකර නැවත උත්සාහ කරන්න."
    });
  }
});

bot.on("message", async (msg) => {
  if (!msg.successful_payment) return;

  const payment = msg.successful_payment;
  const chargeId = payment.telegram_payment_charge_id;

  if (payments.includes(chargeId)) {
    return;
  }

  const [id, userId] = payment.invoice_payload.split(":");
  const product = products.find(p => p.id === Number(id));

  if (
    !product ||
    String(msg.from.id) !== userId ||
    payment.currency !== "XTR" ||
    payment.total_amount !== product.price
  ) {
    console.error("Payment verification failed", chargeId);
    return;
  }

  payments.push(chargeId);
  saveJSON(PAYMENTS_FILE, payments);

  try {
    await bot.sendVideo(
      msg.chat.id,
      product.file_id,
      {
        caption: `❤️ ඔබ මිලදී ගත් වීඩියෝව: ${product.title}`
      }
    );

    await bot.sendMessage(msg.chat.id, "ස්තූතියි! ❤️");
  } catch (error) {
    console.error("Video delivery failed:", error);
    await bot.sendMessage(
      msg.chat.id,
      "ගෙවීම සාර්ථකයි. වීඩියෝව යැවීමේ දෝෂයක් ඇති වුණා. Admin අමතන්න."
    );
  }
});

bot.onText(/^\/terms$/, (msg) => {
  bot.sendMessage(msg.chat.id, "මිලදී ගැනීමට පෙර වීඩියෝ විස්තර සහ මිල පරීක්ෂා කරන්න. ගැටලු සඳහා /support භාවිතා කරන්න.");
});

bot.onText(/^\/support$/, (msg) => {
  bot.sendMessage(msg.chat.id, "ගැටලුවක් තිබේ නම් Admin අමතන්න.");
});

bot.onText(/^\/paysupport$/, (msg) => {
  bot.sendMessage(msg.chat.id, "Payment ගැටලු සඳහා Admin අමතන්න.");
});

bot.on("polling_error", (error) => console.error("Polling:", error.message));

console.log("Sathuta Star Bot is running!");
