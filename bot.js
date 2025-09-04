require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { initializeApp, cert } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

/* ---------- Firebase Admin Init ---------- */
const serviceAccount = require('./serviceAccountKey.json');
initializeApp({
  credential: cert(serviceAccount),
  databaseURL: "https://earn-online-ab1a6-default-rtdb.firebaseio.com"
});
const db = getDatabase();

/* ---------- Helper to get a database ref ---------- */
function dbRef(path) {
  return db.ref(path);
}

/* ---------- OTP Generator ---------- */
function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/* ---------- State Manager ---------- */
const sessions = {}; // userId: { step, otp, selectedPlan }

/* ---------- Plan List ---------- */
const plans = [
  { plan: 1, investment: 340, dailyProfit: 68, totalProfit: 4080 },
  { plan: 2, investment: 740, dailyProfit: 148, totalProfit: 8880 },
  { plan: 3, investment: 1540, dailyProfit: 308, totalProfit: 18480 },
  { plan: 4, investment: 3040, dailyProfit: 608, totalProfit: 36480 },
  { plan: 5, investment: 6040, dailyProfit: 1208, totalProfit: 72480 },
  { plan: 6, investment: 12040, dailyProfit: 2408, totalProfit: 144480 },
  { plan: 7, investment: 35040, dailyProfit: 7008, totalProfit: 420480 },
  { plan: 8, investment: 60040, dailyProfit: 20013, totalProfit: 1200780 },
  { plan: 9, investment: 100040, dailyProfit: 33346, totalProfit: 2000760 },
  { plan: 10, investment: 140040, dailyProfit: 46680, totalProfit: 2800800 },
];

/* ---------- WhatsApp Bot ---------- */
(async () => {
  const client = new Client({
    authStrategy: new LocalAuth({ clientId: 'cust-support-bot' }),
    puppeteer: { 
      headless: true,
      executablePath: "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
    }
  });

  client.on('qr', qr => qrcode.generate(qr, { small: true }));
  client.on('ready', () => console.log("✅ WhatsApp Bot Ready"));

  client.on('message', async msg => {
    try {
      const text = (msg.body || '').trim();
      const lower = text.toLowerCase();
      const userId = msg.from;

      // Ensure session exists for every user
      if (!sessions[userId]) {
        sessions[userId] = { step: null, otp: null, selectedPlan: null };
      }

      // Save message to Firebase
      await dbRef('messages').push({ from: userId, body: text, at: Date.now() });

      // -------- Start OTP Flow --------
      if (lower === "aoa" || lower.includes("assalam")) {
        const otp = generateOTP();
        sessions[userId] = { step: "awaitingOTP", otp, selectedPlan: null };
        await dbRef('otps').push({ phone: userId, otp, createdAt: Date.now() });
        return msg.reply(`👋 Walikum Salam!\nYour OTP is: *${otp}*\nPlease type the OTP to verify your account.`);
      }

      // -------- Verify OTP --------
      if (sessions[userId].step === "awaitingOTP") {
        if (text === sessions[userId].otp) {
          sessions[userId].step = "loggedIn";
          sessions[userId].otp = null;
          return msg.reply("✅ OTP verified!\nType *plans* to see investment options.");
        } else {
          return msg.reply("❌ Invalid OTP. Please try again.");
        }
      }

      // -------- Show Plans --------
      if (lower === "plans") {
        let planText = "💰 *Available Investment Plans* 💰\n\n";
        plans.forEach(p => {
          planText += `*Plan ${p.plan}*\nInvestment: PKR ${p.investment}\nDaily Profit: PKR ${p.dailyProfit}\nTotal Profit: PKR ${p.totalProfit}\nDuration: 60 Days\n\n`;
        });
        planText += "Type the *plan number* to select your plan.";
        return msg.reply(planText);
      }

      // -------- Select Plan & Send Account Details --------
      const selectedPlan = plans.find(p => p.plan.toString() === text);
      if (selectedPlan && sessions[userId].step === "loggedIn") {
        sessions[userId].step = "awaitingPayment";
        sessions[userId].selectedPlan = selectedPlan;

        return msg.reply(
          `💸 You selected *Plan ${selectedPlan.plan}* (PKR ${selectedPlan.investment})\n\n` +
          `📌 Please send your *payment screenshot* to confirm.\n\n` +
          `🏦 Account Details:\n` +
          `*Number:* 03164237623\n` +
          `*Account Holder:* Ali Hassan`
        );
      }

      // -------- Receive Payment Screenshot --------
      if (sessions[userId].step === "awaitingPayment" && msg.hasMedia) {
        sessions[userId].step = "planConfirmed";
        await dbRef('payments').push({
          phone: userId,
          plan: sessions[userId].selectedPlan.plan,
          screenshot: msg.id,
          createdAt: Date.now()
        });
        return msg.reply(`✅ Payment received! Your plan is now active.\nYou will start earning daily profit.`);
      }

      // -------- Withdraw Request --------
      if (lower.startsWith("withdraw") && sessions[userId].step === "loggedIn") {
        sessions[userId].step = "awaitingWithdraw";
        return msg.reply("🏧 Please send your *account number* and *account holder name* for withdrawal.\nFormat:\n1234567890 Ali Hassan");
      }

      // -------- Receive Withdraw Details --------
      if (sessions[userId].step === "awaitingWithdraw") {
        const [accNumber, ...holderParts] = text.split(" ");
        const holderName = holderParts.join(" ");
        if (!accNumber || !holderName) return msg.reply("❌ Invalid format. Send as: 1234567890 Ali Hassan");

        sessions[userId].step = "loggedIn";
        await dbRef('withdrawals').push({
          phone: userId,
          accountNumber: accNumber,
          holderName,
          createdAt: Date.now(),
          status: "processing"
        });
        return msg.reply("✅ Your withdrawal request is received. Your payment is on the way!");
      }

      // -------- Default Help --------
      return msg.reply("👋 Commands:\n- plans\n- withdraw");

    } catch (err) {
      console.error("❌ Error:", err);
      msg.reply("⚠️ Something went wrong.");
    }
  });

  client.initialize();
})();
