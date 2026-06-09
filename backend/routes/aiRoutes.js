import express from "express";
import { protect } from "../middlewares/authMiddleware.js";
import {
  suggestTaskAssignment,
  checkHealthAlerts,
  getNutritionAdvice,
  healthChatbot,
  getHealthTrendPrediction,
  smartEmergencyDetection,
  getSmartReminderSuggestion,
} from "../controllers/aiController.js";

const router = express.Router();

router.post("/suggest-task", protect, suggestTaskAssignment);
router.get("/alerts/:familyId", protect, checkHealthAlerts);
router.get("/nutrition", protect, getNutritionAdvice);
router.post("/chat", protect, healthChatbot);
router.get("/health-trends", protect, getHealthTrendPrediction);        // 📊 NEW
router.get("/emergency-check", protect, smartEmergencyDetection);       // 🚨 NEW
router.get("/smart-reminders", protect, getSmartReminderSuggestion);    // 💊 NEW

export default router;
