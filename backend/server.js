import express from "express";
import cors from "cors";
import cron from "node-cron";
import dotenv from "dotenv";
import http from "http";
import mongoose from "mongoose";
import path from "path";
import { fileURLToPath } from "url";
import { initSocket } from "./socket/socket.js";
import { startReminderJob } from "./utils/reminderJob.js";
import sendEmail from "./utils/sendEmail.js";

// Routes
import authRoutes from "./routes/authRoutes.js";
import passwordRoutes from "./routes/passwordRoutes.js";
import familyRoutes from "./routes/familyRoutes.js";
import taskRoutes from "./routes/taskRoutes.js";
import eventRoutes from "./routes/eventRoutes.js";
import calendarRoutes from "./routes/calendarRoutes.js";
import healthLogRoutes from "./routes/healthLogRoutes.js";
import syncRoutes from "./routes/syncRoutes.js";
import reminderRoutes from "./routes/reminderRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import forumRoutes from "./routes/forumRoutes.js";
import noteRoutes from "./routes/noteRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import aiInsightsRoutes from "./routes/aiInsightsRoutes.js";
import emergencyRoutes from "./routes/emergencyRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import nursebookingRoutes from "./routes/nursebooking.js";

// Schedulers
import "./scheduler/checkMissedReminders.js";
import "./scheduler/taskDueScheduler.js";
import "./scheduler/aiInsightsScheduler.js";
import { generateWeeklyReports } from "./utils/weeklyReport.js";

// Env
dotenv.config();

// Path setup
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ✅ CREATE APP
const app = express();

// ✅ CORS — FIXED
const allowedOrigins = [
<<<<<<< HEAD
 
  //"http://localhost:5173"
  "https://caresyncare-rouge.vercel.app/"
=======
  "http://localhost:5173",
  "http://localhost:3000",
  "https://caresyncare-rouge.vercel.app",
  "https://caresync-final-year-project-software-engineering-production.up.railway.app"
>>>>>>> 3ccc1e01302bc4fcb71db165511a122e168cffc5
];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
}));

// Middleware
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// ✅ DB
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("✅ MongoDB connected"))
  .catch(err => console.error(err));

// Scheduler
cron.schedule("0 9 * * 0", async () => {
  console.log("📊 Running Weekly Reports...");
  await generateWeeklyReports();
});
startReminderJob();

// ✅ ROUTES
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "CareSync Backend is Running 🚀",
    environment: process.env.NODE_ENV || "production",
  });
});

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "OK",
    timestamp: new Date(),
  });
});

app.get("/test-email", async (req, res) => {
  try {
    await sendEmail({
      to: "mnazal250@gmail.com",
      subject: "CareSync Email Test",
      text: "🎉 Congratulations! CareSync email service is working correctly.",
    });
    res.status(200).json({
      success: true,
      message: "Test email sent successfully",
    });
  } catch (error) {
    console.error("❌ Test email failed:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/password", passwordRoutes);
app.use("/api/family", familyRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/healthlogs", healthLogRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/forum", forumRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/sync", syncRoutes);
app.use("/api/reminders", reminderRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/ai-insights", aiInsightsRoutes);
app.use("/api/emergency", emergencyRoutes);
app.use("/api/users", userRoutes);
app.use("/api", nursebookingRoutes);

// Static
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// ✅ SERVER
const server = http.createServer(app);

// ✅ SOCKET
initSocket(server);

// ✅ LISTEN
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Server + Socket running on port ${PORT}`);
});
