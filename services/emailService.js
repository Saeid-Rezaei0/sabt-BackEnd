const nodemailer = require("nodemailer");

let transporter;

function getTransporter() {
  if (!process.env.MAIL_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port: Number(process.env.MAIL_PORT || 587),
      secure: Number(process.env.MAIL_PORT) === 465,
      auth: process.env.MAIL_USER
        ? { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS }
        : undefined,
    });
  }
  return transporter;
}

async function sendMail({ to, subject, text, html }) {
  const t = getTransporter();
  if (!t) {
    console.log(`[DEV] Email to ${to}: ${subject} - ${text}`);
    return;
  }
  await t.sendMail({
    from: process.env.MAIL_FROM || process.env.MAIL_USER,
    to,
    subject,
    text,
    html,
  });
}

async function sendOtpEmail(email, code) {
  await sendMail({
    to: email,
    subject: "کد تأیید ورود",
    text: `کد تأیید شما: ${code}\nاین کد ۲ دقیقه اعتبار دارد.`,
  });
}

module.exports = { sendMail, sendOtpEmail };
