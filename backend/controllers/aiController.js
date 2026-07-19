import FamilyGroup from "../models/FamilyGroup.js";
import Task from "../models/Task.js";
import HealthLog from "../models/HealthLog.js";
import User from "../models/User.js";
import Reminder from "../models/Reminder.js";
import sendEmail from "../utils/sendEmail.js";

/* =====================================================
🔧 SHARED HELPER — Groq AI API Call
===================================================== */
const callGroqAI = async (prompt, temperature = 0.3, maxTokens = 500) => {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: prompt }],
      temperature,
      max_tokens: maxTokens,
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
🧮 1. FAIR TASK DISTRIBUTION — Groq AI
===================================================== */
export const suggestTaskAssignment = async (req, res) => {
  try {
    const { familyId, title, description, dueDate } = req.body;
    const family = await FamilyGroup.findById(familyId).populate("members");
    if (!family) return res.status(404).json({ message: "Family not found" });

    const membersWithContext = await Promise.all(
      family.members.map(async (member) => {
        const taskCount = await Task.countDocuments({ assignedTo: member._id, familyId });
        return { id: member._id.toString(), name: member.name, currentTaskCount: taskCount };
      })
    );

    const prompt = `You are a smart family task manager AI. Assign this task to the best family member.
NEW TASK: Title: ${title}, Description: ${description || "None"}, Due: ${dueDate || "Not specified"}
MEMBERS WORKLOAD: ${JSON.stringify(membersWithContext, null, 2)}
Respond ONLY valid JSON (no markdown):
{"suggestedMemberId":"<id>","suggestedMemberName":"<name>","reason":"<one sentence>"}`;

    const aiResult = await callGroqAI(prompt);
    const memberDetails = family.members.find((m) => m._id.toString() === aiResult.suggestedMemberId);
    if (!memberDetails) return res.status(500).json({ message: "AI returned invalid member ID" });

    res.status(200).json({
      message: `AI suggested: ${memberDetails.name}`,
      reason: aiResult.reason,
      suggestedMember: memberDetails,
      taskPreview: { title, description, dueDate },
    });
  } catch (error) {
    res.status(500).json({ message: "Error suggesting task assignment", error: error.message });
  }
};

/* =====================================================
⚠️ 2. HEALTH ALERT DETECTION — Groq AI
===================================================== */
export const checkHealthAlerts = async (req, res) => {
  try {
    const { familyId } = req.params;
    const logs = await HealthLog.find({ familyId }).populate("recordedBy", "name");
    if (!logs || logs.length === 0) return res.status(200).json({ alerts: [] });

    const logsForAI = logs.map((log) => ({
      logId: log._id.toString(),
      recordedBy: log.recordedBy?.name || "Unknown",
      bloodPressure: log.vitals?.bloodPressure || null,
      sugarLevel: log.vitals?.sugar || null,
      heartRate: log.vitals?.heartRate || null,
      temperature: log.vitals?.temperature || null,
      weight: log.vitals?.weight || null,
    }));

    const prompt = `You are a medical AI. Analyze these health logs for concerning vitals.
LOGS: ${JSON.stringify(logsForAI, null, 2)}
Ranges: BP Normal<120/80, High if systolic>140 or diastolic>90. Sugar Normal 70-140mg/dL. HR Normal 60-100bpm.
Respond ONLY valid JSON (no markdown):
{"alerts":[{"type":"<type>","severity":"<Low|Medium|High|Critical>","message":"<message>","advice":"<one sentence>","logId":"<id>"}]}`;

    const aiResult = await callGroqAI(prompt);
    res.status(200).json({ alerts: aiResult.alerts || [], totalLogsAnalyzed: logs.length });
  } catch (error) {
    res.status(500).json({ message: "Error checking health alerts", error: error.message });
  }
};

/* =====================================================
🥦 3. NUTRITION ADVICE — Groq AI
===================================================== */
export const getNutritionAdvice = async (req, res) => {
  try {
    const { bp, sugar, weight, age, gender } = req.query;
    if (!bp && !sugar && !weight) {
      return res.status(400).json({ message: "Provide at least one vital" });
    }

    const prompt = `You are a certified nutrition AI advisor. Give personalized advice.
VITALS: ${bp ? `BP: ${bp} mmHg` : ""} ${sugar ? `Sugar: ${sugar} mg/dL` : ""} ${weight ? `Weight: ${weight} kg` : ""} ${age ? `Age: ${age}` : ""} ${gender ? `Gender: ${gender}` : ""}
Respond ONLY valid JSON (no markdown):
{"overallStatus":"<Healthy|Needs Attention|Critical>","summary":"<one sentence>","advice":[{"category":"<category>","status":"<Normal|High|Low|Critical>","tip":"<advice>"}],"dietRecommendations":["<food1>","<food2>","<food3>"],"foodsToAvoid":["<food1>","<food2>","<food3>"],"lifestyleTips":["<tip1>","<tip2>"]}`;

    const aiResult = await callGroqAI(prompt);
    res.status(200).json({ vitalsProvided: { bp, sugar, weight, age, gender }, ...aiResult });
  } catch (error) {
    res.status(500).json({ message: "Error generating nutrition advice", error: error.message });
  }
};

/* =====================================================
💬 4. AI HEALTH CHATBOT — Groq AI
===================================================== */
export const healthChatbot = async (req, res) => {
  try {
    const { message, history = [], imageBase64, fileName, fileType } = req.body;
    if (!message && !imageBase64) return res.status(400).json({ message: "Message or image required" });

    const systemPrompt = `You are CareSync AI 🏥, a friendly and knowledgeable health assistant for families.
You help with health questions, medication queries, symptom checking, nutrition advice, and wellness tips.
Use emojis naturally to make responses warm and engaging. Be concise (3-5 sentences max).
Always recommend consulting a doctor for serious medical concerns.
When analyzing health reports or images, extract key information and provide helpful insights.`;

    // Build user message — handle file/image context intelligently
    let userMessageContent = message || "";

    if (imageBase64 && fileName) {
      const isImage = fileType?.startsWith("image/");
      const isPDF = fileType === "application/pdf" || fileName?.endsWith(".pdf");
      const isDoc = fileName?.endsWith(".doc") || fileName?.endsWith(".docx");
      const isTxt = fileName?.endsWith(".txt");

      if (isImage) {
        // For images — use Groq's vision via llama-3.2-11b-vision-preview
        const visionMessages = [
          {
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: {
                  url: `data:${fileType};base64,${imageBase64}`,
                },
              },
              {
                type: "text",
                text: message
                  ? `${message}\n\nPlease analyze this image and provide health-related insights. Use emojis and be friendly.`
                  : "Please analyze this health-related image. Describe what you see, identify any medical reports, prescriptions, or health data visible, and provide helpful insights. Use emojis and be warm and informative.",
              },
            ],
          },
        ];

        const visionResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          },
          body: JSON.stringify({
            model: "llama-3.2-11b-vision-preview",
            messages: [{ role: "system", content: systemPrompt }, ...visionMessages],
            temperature: 0.7,
            max_tokens: 600,
          }),
        });

        const visionData = await visionResponse.json();
        if (!visionData.error && visionData.choices?.[0]) {
          return res.status(200).json({
            reply: visionData.choices[0].message.content,
            timestamp: new Date(),
            processedFile: fileName,
          });
        }
        // Fallback if vision fails
        userMessageContent = `I shared an image named "${fileName}". ${message || "Please provide health context about what might be in a medical image."}`;
      } else if (isPDF || isDoc) {
        userMessageContent = `I'm sharing a health document named "${fileName}" (${fileType}). ${message || "Please acknowledge this and let me know what health information I should look for in such documents, and what questions I can ask you about it."}`;
      } else if (isTxt) {
        // Decode text file and include content
        try {
          const textContent = Buffer.from(imageBase64, "base64").toString("utf-8").slice(0, 2000);
          userMessageContent = `I'm sharing a text file "${fileName}" with this content:\n\n${textContent}\n\n${message || "Please analyze this health-related content and provide insights."}`;
        } catch {
          userMessageContent = `I shared a file named "${fileName}". ${message || "Please provide relevant health context."}`;
        }
      } else {
        userMessageContent = `I shared a file named "${fileName}" (${fileType}). ${message || "Please acknowledge this file and let me know how you can help with health-related questions."}`;
      }
    }

    const messages = [
      { role: "system", content: systemPrompt },
      ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
      { role: "user", content: userMessageContent },
    ];

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages,
        temperature: 0.7,
        max_tokens: 500,
      }),
    });

    const data = await response.json();
    if (data.error) throw new Error(`Groq API Error: ${data.error.message}`);
    const reply = data.choices[0].message.content;
    res.status(200).json({ reply, timestamp: new Date(), processedFile: fileName || null });
  } catch (error) {
    res.status(500).json({ message: "Chatbot error", error: error.message });
  }
};

/* =====================================================
📊 5. HEALTH TREND PREDICTION — Groq AI
===================================================== */
export const getHealthTrendPrediction = async (req, res) => {
  try {
    const userId = req.user._id;

    // Last 30 days logs
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const logs = await HealthLog.find({
      recordedBy: userId,
      date: { $gte: thirtyDaysAgo },
    }).sort({ date: 1 });

    if (logs.length < 2) {
      return res.status(200).json({
        prediction: null,
        message: "Need at least 2 health logs in the last 30 days for trend analysis.",
        logsAnalyzed: logs.length,
      });
    }

    const vitalsHistory = logs.map((log) => ({
      date: new Date(log.date).toLocaleDateString(),
      bp: log.vitals?.bloodPressure
        ? `${log.vitals.bloodPressure.systolic}/${log.vitals.bloodPressure.diastolic}`
        : null,
      sugar: log.vitals?.sugar || null,
      heartRate: log.vitals?.heartRate || null,
      weight: log.vitals?.weight || null,
    }));

    const prompt = `You are a medical AI analyzing health trends over time. Based on this patient's vitals history, predict trends for next week and provide actionable advice.

VITALS HISTORY (${logs.length} records, last 30 days):
${JSON.stringify(vitalsHistory, null, 2)}

Analyze trends (increasing/decreasing/stable) for each vital and predict next week's risk.
Respond ONLY valid JSON (no markdown, no backticks):
{
  "overallRisk": "<Low|Medium|High|Critical>",
  "trendSummary": "<2 sentence overall trend summary>",
  "predictions": [
    {
      "vital": "<e.g. Blood Pressure>",
      "currentTrend": "<Increasing|Decreasing|Stable>",
      "prediction": "<what might happen next week>",
      "riskLevel": "<Low|Medium|High|Critical>",
      "action": "<specific action to take>"
    }
  ],
  "weeklyRecommendations": ["<rec 1>", "<rec 2>", "<rec 3>"],
  "shouldSeeDoctor": <true|false>,
  "doctorAdvice": "<reason to see doctor or empty string>"
}`;

    const aiResult = await callGroqAI(prompt, 0.3, 600);

    res.status(200).json({
      ...aiResult,
      logsAnalyzed: logs.length,
      periodAnalyzed: "Last 30 days",
    });
  } catch (error) {
    res.status(500).json({ message: "Error generating health trend prediction", error: error.message });
  }
};

/* =====================================================
🚨 6. EMERGENCY SMART DETECTION — Groq AI (UPDATED)
   ---------------------------------------------------
   GET /api/ai/emergency/detect            -> auto check (logged-in user's own latest logs)
   GET /api/ai/emergency/detect/:logId     -> manual check (Alert button, family-aware)
===================================================== */
export const smartEmergencyDetection = async (req, res) => {
  try {
    const userId = req.user._id;
    const { logId } = req.params;

    let recentLogs;
    let referenceFamilyId = null;

    if (logId) {
      // Manual check — triggered from a specific row's "Alert" button.
      // Pull the last 3 logs for THAT family, not just the logged-in user,
      // so it works correctly when checking a family member's vitals.
      const targetLog = await HealthLog.findById(logId).populate("familyId", "name");
      if (!targetLog) {
        return res.status(404).json({ message: "Health log not found" });
      }

      referenceFamilyId = targetLog.familyId?._id || targetLog.familyId;

      recentLogs = referenceFamilyId
        ? await HealthLog.find({ familyId: referenceFamilyId })
            .sort({ date: -1 })
            .limit(3)
            .populate("familyId", "name")
            .populate("recordedBy", "name email")
        : [targetLog];
    } else {
      // Auto check — runs right after a new vital is saved by the logged-in user.
      recentLogs = await HealthLog.find({ recordedBy: userId })
        .sort({ date: -1 })
        .limit(3)
        .populate("familyId", "name")
        .populate("recordedBy", "name email");
    }

    if (!recentLogs.length) {
      return res.status(200).json({ emergency: false, message: "No recent health logs found." });
    }

    const latestLog = recentLogs[0];

    // Build trend data
    const vitalsData = recentLogs.map((log) => ({
      date: new Date(log.date).toLocaleString(),
      bp: log.vitals?.bloodPressure
        ? `${log.vitals.bloodPressure.systolic}/${log.vitals.bloodPressure.diastolic}`
        : null,
      sugar: log.vitals?.sugar || null,
      heartRate: log.vitals?.heartRate || null,
      temperature: log.vitals?.temperature || null,
      oxygenSaturation: log.vitals?.oxygenSaturation || null,
    }));

    const prompt = `You are an emergency medical AI. Analyze these recent vitals for emergency conditions.

RECENT VITALS (most recent first):
${JSON.stringify(vitalsData, null, 2)}

Emergency thresholds:
- BP: systolic > 180 or < 70 = EMERGENCY
- Sugar: > 400 or < 50 = EMERGENCY  
- Heart Rate: > 150 or < 40 = EMERGENCY
- Temperature: > 39.5°C or < 35°C = EMERGENCY
- O2 Saturation: < 90% = EMERGENCY

Also check for sudden changes between readings (e.g. BP jumped 30+ points).

Respond ONLY valid JSON (no markdown):
{
  "isEmergency": <true|false>,
  "emergencyLevel": "<None|Warning|Critical|Life-threatening>",
  "reason": "<why this is or is not an emergency>",
  "immediateAction": "<what to do right now>",
  "callAmbulance": <true|false>
}`;

    // callGroqAI already parses JSON internally (see helper at top of file).
    const aiResult = await callGroqAI(prompt, 0.2, 300);

    // If emergency detected, send alert to family
    const familyRef = latestLog.familyId?._id || latestLog.familyId;

    if (aiResult.isEmergency && familyRef) {
      const family = await FamilyGroup.findById(familyRef).populate("members", "name email");

      if (family?.members?.length) {
        const emailList = family.members.map((m) => m.email).filter(Boolean);

        // If this was a manual check on a specific log, use that log's
        // recordedBy as the patient name; otherwise use the logged-in user.
        const patientUser = logId
          ? latestLog.recordedBy
          : await User.findById(userId).select("name");

        if (emailList.length) {
          await sendEmail({
            email: emailList,
            subject: `🚨 EMERGENCY ALERT — ${aiResult.emergencyLevel} — ${patientUser?.name || "Family Member"}`,
            html: `
              <h2 style="color:red">🚨 AI Emergency Detection Alert</h2>
              <p><strong>Patient:</strong> ${patientUser?.name || "Unknown"}</p>
              <p><strong>Level:</strong> ${aiResult.emergencyLevel}</p>
              <p><strong>Reason:</strong> ${aiResult.reason}</p>
              <p><strong>Immediate Action:</strong> ${aiResult.immediateAction}</p>
              ${aiResult.callAmbulance ? "<p style='color:red;font-size:18px'><strong>⚠️ CALL AMBULANCE IMMEDIATELY</strong></p>" : ""}
              <p><em>Powered by Groq AI — CareSync Emergency System</em></p>
            `,
            message: `EMERGENCY: ${aiResult.reason}. Action: ${aiResult.immediateAction}`,
          });

          console.log(`🚨 Emergency alert sent to ${emailList.length} family members`);
        }
      }
    }

    res.status(200).json({
      ...aiResult,
      vitalsChecked: vitalsData[0],
      timestamp: new Date(),
    });
  } catch (error) {
    res.status(500).json({ message: "Error in emergency detection", error: error.message });
  }
};

/* =====================================================
💊 7. SMART MEDICINE REMINDER — Groq AI
===================================================== */
export const getSmartReminderSuggestion = async (req, res) => {
  try {
    const userId = req.user._id;

    // Get user's existing reminders
    const families = await FamilyGroup.find({ members: userId }).select("_id");
    const familyIds = families.map((f) => f._id);

    const existingReminders = await Reminder.find({ family: { $in: familyIds } })
      .sort({ scheduledTime: 1 })
      .limit(20);

    // Get health logs for context
    const recentLogs = await HealthLog.find({ recordedBy: userId })
      .sort({ date: -1 })
      .limit(5);

    const latestVitals = recentLogs[0]?.vitals || {};
    const missedReminders = existingReminders.filter(
      (r) => !r.isCompleted && new Date(r.scheduledTime) < new Date()
    );

    const remindersData = existingReminders.map((r) => ({
      title: r.title,
      scheduledTime: new Date(r.scheduledTime).toLocaleString(),
      isCompleted: r.isCompleted,
      overdue: !r.isCompleted && new Date(r.scheduledTime) < new Date(),
    }));

    const prompt = `You are a smart health reminder AI assistant. Analyze this patient's reminder history and health data to suggest optimal reminder times and provide insights.

CURRENT REMINDERS:
${JSON.stringify(remindersData, null, 2)}

LATEST HEALTH VITALS:
BP: ${latestVitals?.bloodPressure ? `${latestVitals.bloodPressure.systolic}/${latestVitals.bloodPressure.diastolic}` : "Not recorded"}
Sugar: ${latestVitals?.sugar || "Not recorded"} mg/dL
Heart Rate: ${latestVitals?.heartRate || "Not recorded"} bpm

MISSED REMINDERS COUNT: ${missedReminders.length}

Based on this data, provide smart reminder recommendations.
Respond ONLY valid JSON (no markdown):
{
  "missedCount": ${missedReminders.length},
  "insights": ["<insight 1>", "<insight 2>"],
  "bestReminderTimes": ["<time suggestion 1>", "<time suggestion 2>", "<time suggestion 3>"],
  "missedAlerts": ${missedReminders.length > 0 ? `["${missedReminders.slice(0, 3).map(r => r.title).join('","')}"]` : "[]"},
  "healthBasedSuggestions": ["<health-specific reminder suggestion 1>", "<suggestion 2>"],
  "overallAdherence": "<Good|Fair|Poor>"
}`;

    const aiResult = await callGroqAI(prompt, 0.4, 400);

    res.status(200).json({
      ...aiResult,
      totalReminders: existingReminders.length,
      missedReminders: missedReminders.map((r) => ({
        title: r.title,
        scheduledTime: r.scheduledTime,
        overdueSince: Math.round((new Date() - new Date(r.scheduledTime)) / (1000 * 60 * 60)) + " hours",
      })),
    });
  } catch (error) {
    res.status(500).json({ message: "Error generating reminder suggestions", error: error.message });
  }
};