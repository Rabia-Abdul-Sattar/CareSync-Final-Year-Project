import HealthLog from "../models/HealthLog.js";
import FamilyGroup from "../models/FamilyGroup.js";
import User from "../models/User.js";
import sendEmail from "../utils/sendEmail.js";

/* =====================================================
🔧 Groq AI Helper
===================================================== */
const callGroqAI = async (prompt) => {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
    }),
  });
  const data = await response.json();
  if (data.error) throw new Error(`Groq API Error: ${data.error.message}`);
  if (!data.choices?.[0]) throw new Error("Groq returned no content");
  const rawText = data.choices[0].message.content;
  const clean = rawText.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
};

/* =====================================================
🥦 AI — BUILD SUGGESTIONS (replaces hardcoded function)
===================================================== */
const buildSuggestionObject = async (vitals = {}, notes = "") => {
  try {
    const s = vitals?.bloodPressure?.systolic || 0;
    const d = vitals?.bloodPressure?.diastolic || 0;
    const sugar = vitals?.sugar || 0;
    const hr = vitals?.heartRate || 0;
    const weight = vitals?.weight || 0;

    const prompt = `You are a medical AI. Analyze these vitals and give personalized health suggestions.
VITALS: BP ${s}/${d} mmHg, Sugar ${sugar} mg/dL, HR ${hr} bpm, Weight ${weight} kg
Notes: ${notes || "None"}
Normal ranges: BP<120/80, Sugar 70-140, HR 60-100, Temp 36.1-37.2C
Respond ONLY valid JSON (no markdown):
{"headline":"<short summary>","messages":["<obs 1>","<obs 2>","<obs 3>"],"meals":{"breakfast":"<suggestion>","lunch":"<suggestion>","dinner":"<suggestion>"},"lifestyle":["<tip 1>","<tip 2>","<tip 3>"]}`;

    return await callGroqAI(prompt);
  } catch (err) {
    console.error("AI suggestion fallback:", err.message);
    return {
      headline: "Health log recorded",
      messages: ["Vitals recorded successfully. Keep monitoring regularly."],
      meals: { breakfast: "Oatmeal with fruits.", lunch: "Grilled protein + salad.", dinner: "Light soup or steamed vegetables." },
      lifestyle: ["Drink 8 glasses of water", "5 min deep breathing", "Avoid heavy caffeine"],
    };
  }
};

/* =====================================================
🚨 AI — HEALTH ALERT (replaces hardcoded thresholds)
===================================================== */
export const checkVitalsAndSendAlert = async (healthLog) => {
  try {
    console.log("🟢 checkVitalsAndSendAlert triggered for HealthLog ID:", healthLog._id);

    await healthLog.populate([
      { path: "recordedBy", select: "name email" },
      { path: "familyId", select: "name" },
    ]);

    const { vitals, recordedBy, familyId } = healthLog;
    if (!vitals || Object.keys(vitals).length === 0) {
      console.log("⚠️ No vitals found, skipping alert.");
      return;
    }

    const prompt = `You are a medical AI. Analyze these vitals and detect critical values needing immediate attention.
VITALS:
${vitals.heartRate ? `- Heart Rate: ${vitals.heartRate} bpm (Normal: 60-100)` : ""}
${vitals.bloodPressure ? `- BP: ${vitals.bloodPressure.systolic}/${vitals.bloodPressure.diastolic} mmHg (Normal: <120/80)` : ""}
${vitals.sugar ? `- Sugar: ${vitals.sugar} mg/dL (Normal: 70-140)` : ""}
${vitals.weight ? `- Weight: ${vitals.weight} kg` : ""}
${vitals.temperature ? `- Temperature: ${vitals.temperature}°C (Normal: 36.1-37.2)` : ""}
${vitals.oxygenSaturation ? `- O2 Saturation: ${vitals.oxygenSaturation}% (Normal: 95-100)` : ""}
Generate alerts ONLY for abnormal values. If all normal, return empty array.
Respond ONLY valid JSON (no markdown):
{"alerts":["<alert 1>","<alert 2>"],"severity":"<Normal|Warning|Critical>","summary":"<one sentence>"}`;

    let aiResult;
    try {
      aiResult = await callGroqAI(prompt);
    } catch (aiErr) {
      console.error("AI alert error:", aiErr.message);
      aiResult = { alerts: ["Health vitals recorded — please review."], severity: "Normal", summary: "Vitals logged." };
    }

    const alerts = aiResult.alerts || [];
    if (alerts.length === 0) {
      console.log("✅ All vitals normal — no alert needed.");
      return;
    }

    console.log(`🚨 AI detected ${alerts.length} alert(s) — Severity: ${aiResult.severity}`);

    let users = [];
    if (familyId?._id) {
      const family = await FamilyGroup.findById(familyId._id).populate("members", "name email _id");
      if (family?.members) users = family.members;
    }
    if (!users.some((u) => u._id.equals(recordedBy._id))) {
      users.push({ _id: recordedBy._id, name: recordedBy.name, email: recordedBy.email });
    }

    const emailList = users.map((u) => u.email).filter(Boolean);
    if (!emailList.length) { console.log("⚠️ No recipients found."); return; }

    console.log("📧 Sending alert to:", emailList);

    await sendEmail({
      email: emailList,
      subject: `🚨 AI Health Alert — ${aiResult.severity}`,
      html: `<h2>🚨 AI Health Alert — ${aiResult.severity}</h2>
        <p><strong>Recorded By:</strong> ${recordedBy?.name || "Unknown"}</p>
        <p><strong>Family:</strong> ${familyId?.name || "Unknown"}</p>
        <p><strong>Summary:</strong> ${aiResult.summary}</p>
        <h3>Alerts:</h3><ul>${alerts.map((a) => `<li>${a}</li>`).join("")}</ul>
        <p><em>Powered by Groq AI — CareSync</em></p>`,
      message: alerts.join("\n"),
    });

    console.log("✅ AI Alert email sent successfully.");
  } catch (error) {
    console.error("❌ Error in checkVitalsAndSendAlert:", error);
  }
};

/* =====================================================
CREATE HEALTH LOG
===================================================== */
export const createHealthLog = async (req, res) => {
  try {
    const { familyId, vitals = {}, notes = "", date } = req.body;
    if ((!vitals || Object.keys(vitals).length === 0) && !notes) {
      return res.status(400).json({ success: false, message: "Provide vitals or notes" });
    }

    const suggestionObj = await buildSuggestionObject(vitals, notes);

    const newLog = await HealthLog.create({
      recordedBy: req.user._id,
      familyId, vitals, notes,
      date: date || new Date(),
      suggestions: suggestionObj,
    });

    await newLog.populate([
      { path: "recordedBy", select: "name email" },
      { path: "familyId", select: "name" },
    ]);

    await checkVitalsAndSendAlert(newLog);

    return res.status(201).json({ success: true, log: newLog });
  } catch (error) {
    console.error("createHealthLog error:", error);
    return res.status(500).json({ success: false, message: "Error creating health log", error: error.message });
  }
};

/* =====================================================
OTHER FUNCTIONS
===================================================== */
export const getFamilyHealthLogs = async (req, res) => {
  try {
    const { familyId } = req.params;
    const onlyMine = req.query.onlyMine === "true";
    if (!familyId) return res.status(400).json({ success: false, message: "Family ID is required" });
    const query = { familyId };
    if (onlyMine) query.recordedBy = req.user._id;
    const logs = await HealthLog.find(query).populate("recordedBy", "name email").populate("familyId", "name").sort({ date: -1 });
    res.status(200).json({ success: true, logs });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching logs" });
  }
};

export const getUserHealthLogs = async (req, res) => {
  try {
    const logs = await HealthLog.find({ recordedBy: req.user._id }).populate("familyId", "name").populate("recordedBy", "name email").sort({ date: -1 });
    res.status(200).json({ success: true, logs });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error fetching logs" });
  }
};

export const getHealthLogById = async (req, res) => {
  try {
    const log = await HealthLog.findById(req.params.id).populate("recordedBy", "name email").populate("familyId", "name");
    if (!log) return res.status(404).json({ success: false, message: "Log not found" });
    res.json({ success: true, log });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const updateHealthLog = async (req, res) => {
  try {
    const { logId } = req.params;
    const { vitals, notes, date } = req.body;
    const log = await HealthLog.findById(logId);
    if (!log) return res.status(404).json({ success: false, message: "Log not found" });
    if (vitals) {
      log.vitals = vitals;
      log.suggestions = await buildSuggestionObject(vitals, notes || log.notes);
    }
    if (notes) log.notes = notes;
    if (date) log.date = date;
    await log.save();
    await log.populate("recordedBy", "name email");
    res.status(200).json({ success: true, log });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error updating log" });
  }
};

export const deleteHealthLog = async (req, res) => {
  try {
    const { logId } = req.params;
    const log = await HealthLog.findById(logId);
    if (!log) return res.status(404).json({ success: false, message: "Log not found" });
    await log.deleteOne();
    res.status(200).json({ success: true, message: "Log deleted" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error deleting log" });
  }
};

export const getMyHealthLogs = getUserHealthLogs;
