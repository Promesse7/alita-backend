const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const connectDB = require("./config/db");
const cron = require("node-cron");
const Case = require("./models/Case");
const User = require("./models/User");

dotenv.config();
connectDB();

const app = express();
app.use(cors());
app.use(express.json());
app.use("/uploads", express.static(require("path").join(__dirname, "uploads")));

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/cases", require("./routes/caseRoutes"));

// Basic notification utilities (email/SMS) setup placeholders
const nodemailer = require("nodemailer");
const twilio = require("twilio");
const mailer = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: false,
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
}) : null;
const sms = process.env.TWILIO_SID && process.env.TWILIO_TOKEN ? twilio(process.env.TWILIO_SID, process.env.TWILIO_TOKEN) : null;

app.post("/api/notify/test", async (req, res) => {
  try {
    if (mailer) await mailer.sendMail({ from: process.env.SMTP_FROM || "no-reply@inzira.local", to: req.body.to, subject: "Inzira Test", text: "Test" });
    if (sms && req.body.phone) await sms.messages.create({ from: process.env.TWILIO_FROM, to: req.body.phone, body: "Inzira Test" });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ msg: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

// SLA Escalation: escalate cases in_review older than X days to urgent and notify
const Settings = require("./models/Settings");
async function getSlaDays() {
  try {
    const s = await Settings.findOne({ key: 'SLA_DAYS' });
    return Number(s?.value || process.env.SLA_DAYS || 5);
  } catch { return Number(process.env.SLA_DAYS || 5); }
}
cron.schedule("0 * * * *", async () => {
  try {
    const SLA_DAYS = await getSlaDays();
    const threshold = new Date(Date.now() - SLA_DAYS * 24 * 60 * 60 * 1000);
    const toEscalate = await Case.find({ status: "in_review", updatedAt: { $lt: threshold }, escalatedAt: { $exists: false } });
    for (const c of toEscalate) {
      c.priority = "urgent";
      c.escalatedAt = new Date();
      await c.save();
      // notify
      try {
        const { sendEmail } = require('./utils/notify');
        await sendEmail(process.env.NOTIFY_EMAIL, `Escalated case ${c._id}`, `Case escalated to urgent`);
      } catch {}
    }
  } catch (err) {
    console.error("SLA escalation error", err.message);
  }
});
