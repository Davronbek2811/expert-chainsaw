// bot-server.js
require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const { Telegraf, Markup } = require('telegraf');
const nodemailer = require('nodemailer');

const BOT_TOKEN = process.env.BOT_TOKEN;             // Telegram bot token
const GROUP_CHAT_ID = process.env.GROUP_CHAT_ID;   // shifokorlar guruhining chat id (masalan -100xxxx)
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;   // (ixtiyoriy) adminga xabar uchun
const GMAIL_USER = process.env.GMAIL_USER;         // for nodemailer (doctor group email)
const GMAIL_PASS = process.env.GMAIL_PASS;         // app password yoki parol

if (!BOT_TOKEN || !GROUP_CHAT_ID) {
  console.error('BOT_TOKEN va GROUP_CHAT_ID ni .env ga qo\'ying.');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
const app = express();
app.use(bodyParser.json());

// Nodemailer transporter (Gmail SMTPS)
let transporter = null;
if (GMAIL_USER && GMAIL_PASS) {
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: GMAIL_USER,
      pass: GMAIL_PASS
    }
  });
}

// Helper: build message text from booking data
function buildBookingText(booking) {
  // booking kutilyapti: { id, patient_name, patient_email, doctor, date, time, note, from_site_url }
  return `🩺 *Yangi bron* (ID: ${booking.id})\n\n` +
         `👤 *Patsient:* ${booking.patient_name}\n` +
         `✉️ *Email:* ${booking.patient_email || '—'}\n` +
         `👨‍⚕️ *Doktor:* ${booking.doctor || '—'}\n` +
         `📅 *Sana:* ${booking.date || '—'}\n` +
         `⏰ *Vaqt:* ${booking.time || '—'}\n` +
         (booking.note ? `📝 *Izoh:* ${booking.note}\n` : '') +
         (booking.from_site_url ? `🔗 Source: ${booking.from_site_url}\n` : '') +
         `\nIDni nijobat bilan saqlang.`;
}

// Endpoint: site dan booking kelganda chaqiradi
// POST /notify  JSON: { id, patient_name, patient_email, doctor, date, time, note, callback_url, from_site_url }
app.post('/notify', async (req, res) => {
  try {
    const booking = req.body;
    if (!booking || !booking.id) return res.status(400).json({ error: 'booking.id kerak' });

    const text = buildBookingText(booking);

    // Inline keyboard: Olish / Rad etish
    const keyboard = Markup.inlineKeyboard([
      Markup.button.callback('✅ Olish', `accept:${booking.id}`),
      Markup.button.callback('❌ Rad etish', `reject:${booking.id}`)
    ]);

    // Send to Telegram group
    const sent = await bot.telegram.sendMessage(GROUP_CHAT_ID, text, { parse_mode: 'Markdown', ...keyboard });

    // Optionally send email to the doctors' Gmail group
    if (transporter && GMAIL_USER) {
      const mailOptions = {
        from: `"Clinic Bot" <${GMAIL_USER}>`,
        to: GMAIL_USER, // agar guruh email bo'lsa shu yerga yuboradi
        subject: `Yangi bron: ${booking.patient_name} (${booking.id})`,
        text: text.replace(/\*([^*]+)\*/g, '$1'), // oddiy text
        html: `<pre>${text}</pre>`
      };
      transporter.sendMail(mailOptions).catch(err => {
        console.error('Email yuborishda xato:', err);
      });
    }

    // Javob: telegram message_id va booking id qaytadi
    res.json({ ok: true, tg_message_id: sent.message_id, tg_chat_id: sent.chat.id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'server error' });
  }
});

// Callback handling: user guruhda Olish yoki Rad etish bosganda
bot.on('callback_query', async (ctx) => {
  try {
    const data = ctx.callbackQuery.data; // e.g. "accept:123" yoki "reject:123"
    const fromUser = ctx.from; // kim bosgan
    const [action, bookingId] = data.split(':');

    if (!bookingId) {
      await ctx.answerCbQuery('ID topilmadi');
      return;
    }

    // Build new text to reflect status
    const who = `${fromUser.first_name || ''}${fromUser.last_name ? ' ' + fromUser.last_name : ''}`;
    let statusText = '';
    if (action === 'accept') {
      statusText = `\n\n✅ *Bron qabul qilindi* — ${who} (id: ${fromUser.id})`;
    } else if (action === 'reject') {
      statusText = `\n\n❌ *Bron rad etildi* — ${who} (id: ${fromUser.id})`;
    } else {
      await ctx.answerCbQuery('Noma\'lum amaliyot');
      return;
    }

    // Edit original message (append status). We can fetch original message text
    const chatId = ctx.chat.id;
    const messageId = ctx.callbackQuery.message.message_id;
    const oldText = ctx.callbackQuery.message.text || '';

    const newText = oldText + statusText;

    // Disable buttons by replacing keyboard with nothing
    await ctx.editMessageText(newText, { parse_mode: 'Markdown' }).catch(async (err) => {
      // Ba'zan editMessageText ishlamay qolishi mumkin (masalan, boshqa tahrir qilingan bo'lsa).
      console.error('editMessageText error:', err);
      // try to at least answer the callback
    });

    await ctx.answerCbQuery(action === 'accept' ? 'Bron olindi' : 'Bron rad etildi');

    // Agar bookingdan callback_url bo'lsa, botga yuborish (site ga status qaytarish)
    // Biz saytni /notify da callback_url yuborishni kutamiz; callback_url ni telegram callback_query ichida qayerdan olish mumkin emas.
    // Shuning uchun agar siz saytga callback_url yuborishni xohlasangiz, /notify endpointiga callback_url ni kiriting va biz response sifatida tg_message_id qaytaramiz.
    // Keyin sayt telegram message_id asosida statusni qo'lga olishi mumkin. Yoki quyida boshqa oson yo'l: agar booking ma'lumotlarini botda saqlashni istasangiz, qo'shimcha DB kerak bo'ladi.

    // Notify admin if ADMIN_CHAT_ID mavjud
    if (process.env.ADMIN_CHAT_ID) {
      await bot.telegram.sendMessage(process.env.ADMIN_CHAT_ID,
        `Booking ${bookingId} — ${action === 'accept' ? 'qabul qilindi' : 'rad etildi'} by ${who}`);
    }

  } catch (err) {
    console.error('callback_query handling error:', err);
  }
});

// Start express server + bot.launch()
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// Start bot (polling)
bot.launch().then(() => {
  console.log('Bot started (polling).');
});

// Graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
