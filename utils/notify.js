const nodemailer = require("nodemailer");
const twilio = require("twilio");

const mailer = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: false,
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
}) : null;

const sms = process.env.TWILIO_SID && process.env.TWILIO_TOKEN ? twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN) : null;

async function sendEmail(to, subject, text) {
  if (!mailer || !to) return false;
  await mailer.sendMail({ from: process.env.SMTP_FROM || "no-reply@inzira.local", to, subject, text });
  return true;
}

async function sendSMS(phone, body) {
  if (!sms || !phone) return false;
  await sms.messages.create({ from: process.env.TWILIO_FROM, to: phone, body });
  return true;
}

module.exports = { sendEmail, sendSMS };


