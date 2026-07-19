// routes/healthlog
import express from "express";
import { protect } from "../middlewares/authMiddleware.js";
import {
  createHealthLog,
  getFamilyHealthLogs,
  getHealthLogById,
  getUserHealthLogs,
  updateHealthLog,
  deleteHealthLog,
} from "../controllers/healthLogController.js";

// 🚨 Emergency detection lives in the AI controller (aiController.js),
// not healthLogController.js. Adjust this path if your file is named
// differently (e.g. "../controllers/AiController.js").
import { smartEmergencyDetection } from "../controllers/aiController.js";

const router = express.Router();

router.post("/", protect, createHealthLog);
router.get("/family/:familyId", protect, getFamilyHealthLogs);
router.get("/user/:userId", protect, getUserHealthLogs);

// NEW: Get all logs for CURRENT logged-in user
router.get("/me", protect, getUserHealthLogs);

/* =====================================================
🚨 EMERGENCY AI DETECTION ROUTES (NEW)
   - /emergency/detect          -> auto check (logged-in user's own latest logs)
   - /emergency/detect/:logId   -> manual check from a specific row's "Alert" button
   IMPORTANT: these must be declared BEFORE "/:id" below, otherwise
   Express will match "/emergency" as an :id param and break this route.
===================================================== */
router.get("/emergency/detect", protect, smartEmergencyDetection);
router.get("/emergency/detect/:logId", protect, smartEmergencyDetection);

// GET single health log by ID
router.get("/:id", protect, getHealthLogById);
router.put("/:logId", protect, updateHealthLog);
router.delete("/:logId", protect, deleteHealthLog);

export default router;