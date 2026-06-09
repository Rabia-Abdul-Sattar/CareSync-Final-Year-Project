import HealthLog from "../models/HealthLog.js";
import Task from "../models/Task.js";
import Event from "../models/Event.js";
import Reminder from "../models/Reminder.js";
import FamilyGroup from "../models/FamilyGroup.js";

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
      temperature: 0.4,
      max_tokens: 600,
    }),
  });
  const data = await response.json();
  if (data.error) throw new Error(`Groq Error: ${data.error.message}`);
  const rawText = data.choices[0].message.content;
  const clean = rawText.replace(/```json|```/g, "").trim();
  return JSON.parse(clean);
};

export const getAIInsights = async (req, res) => {
  try {
    const userId = req.user._id;
    const today = new Date();

    const healthLogsRaw = await HealthLog.find({ recordedBy: userId }).sort({ date: -1 }).limit(5);
    const totalTasks = await Task.countDocuments({ assignedTo: userId });
    const completedTasks = await Task.countDocuments({ assignedTo: userId, status: "Completed" });
    const overdueTasks = await Task.countDocuments({ assignedTo: userId, dueDate: { $lt: today }, status: { $ne: "Completed" } });

    const families = await FamilyGroup.find({ members: userId });
    const familyIds = families.map((f) => f._id);

    const upcomingEventsRaw = await Event.find({
      $or: [{ userId }, { familyId: { $in: familyIds } }],
      date: { $gte: today },
    }).sort({ date: 1 }).limit(5);

    const remindersRaw = await Reminder.find({ createdBy: userId }).sort({ date: 1 }).limit(5);

    const familyTasksAll = await Task.find({ family: { $in: familyIds } });
    const tasksByYou = familyTasksAll.filter((t) => t.assignedTo?.toString() === userId.toString()).length;
    const tasksByOthers = familyTasksAll.length - tasksByYou;
    const upcomingFamilyEvents = await Event.countDocuments({ familyId: { $in: familyIds }, date: { $gte: today } });

    const latestVitals = healthLogsRaw[0]?.vitals || {};
    const vitalsText = [
      latestVitals?.bloodPressure ? `BP: ${latestVitals.bloodPressure.systolic}/${latestVitals.bloodPressure.diastolic}` : "",
      latestVitals?.sugar ? `Sugar: ${latestVitals.sugar} mg/dL` : "",
      latestVitals?.heartRate ? `HR: ${latestVitals.heartRate} bpm` : "",
      latestVitals?.weight ? `Weight: ${latestVitals.weight} kg` : "",
    ].filter(Boolean).join(", ");

    // Single AI call — no repetition
    const prompt = `You are CareSync AI. Generate exactly 4-5 unique, non-repetitive personalized insights for a family health app user.

USER DATA SUMMARY:
- Latest Vitals: ${vitalsText || "No vitals recorded yet"}
- Health Logs Count: ${healthLogsRaw.length}
- Tasks: ${totalTasks} total, ${completedTasks} completed, ${overdueTasks} overdue
- Upcoming Events: ${upcomingEventsRaw.length}
- Pending Reminders: ${remindersRaw.length}
- Family Tasks by You: ${tasksByYou}, by Others: ${tasksByOthers}

RULES:
- Generate EXACTLY 4 unique health suggestions (no duplicates)
- Generate EXACTLY 2 unique task suggestions
- Generate EXACTLY 2 unique family suggestions
- Each suggestion must be different and actionable
- Be friendly and use specific numbers from the data

Respond ONLY valid JSON (no markdown):
{
  "healthSuggestions": ["<unique tip 1>", "<unique tip 2>", "<unique tip 3>", "<unique tip 4>"],
  "taskSuggestions": ["<unique task tip 1>", "<unique task tip 2>"],
  "familySuggestions": ["<unique family tip 1>", "<unique family tip 2>"],
  "eventSuggestions": ["<unique event tip>"],
  "reminderSuggestions": ["<unique reminder tip>"],
  "overallWellness": "<one warm encouraging sentence>"
}`;

    let aiResult;
    try {
      aiResult = await callGroqAI(prompt);
    } catch (err) {
      console.error("Groq fallback:", err.message);
      aiResult = {
        healthSuggestions: [
          "Log your vitals daily for better health tracking.",
          overdueTasks > 0 ? `You have ${overdueTasks} overdue tasks — address them soon.` : "Your task completion is on track!",
          vitalsText ? `Your latest reading: ${vitalsText} — keep monitoring.` : "Start recording your vitals today.",
          "Stay hydrated and maintain a regular sleep schedule.",
        ],
        taskSuggestions: [
          overdueTasks > 0 ? `Prioritize your ${overdueTasks} overdue task(s) today.` : "Great job keeping up with tasks!",
          totalTasks > completedTasks ? "Focus on high-priority tasks during your peak hours." : "All tasks complete — great work!",
        ],
        familySuggestions: [
          tasksByYou > tasksByOthers ? "Consider delegating some tasks to family members." : "Great teamwork with your family!",
          "Schedule a family check-in to discuss upcoming events.",
        ],
        eventSuggestions: [upcomingEventsRaw.length > 0 ? "Prepare for your upcoming events in advance." : "No upcoming events — consider scheduling family time."],
        reminderSuggestions: [remindersRaw.length > 0 ? "Stay on top of your reminders." : "All reminders are clear!"],
        overallWellness: "Keep up the great work maintaining your family's health and wellbeing! 💪",
      };
    }

    // Format — ONE suggestion per health log (no flatMap repeating)
    const uniqueHealthSuggestions = aiResult.healthSuggestions || [];
    const healthLogs = healthLogsRaw.slice(0, 1).map((log) => ({
      date: log.date,
      suggestions: uniqueHealthSuggestions, // only show once, not per-log
    }));

    res.status(200).json({
      healthLogs,
      tasks: { total: totalTasks, completed: completedTasks, overdue: overdueTasks, suggestions: aiResult.taskSuggestions || [] },
      events: upcomingEventsRaw.map((ev) => ({ title: ev.title, date: ev.date, suggestions: aiResult.eventSuggestions || [] })),
      reminders: remindersRaw.map((r) => ({ title: r.title || "Reminder", date: r.nextRun || r.date || new Date(), suggestions: aiResult.reminderSuggestions || [] })),
      family: { tasksCompletedByYou: tasksByYou, tasksCompletedByOthers: tasksByOthers, upcomingEvents: upcomingFamilyEvents, suggestions: aiResult.familySuggestions || [] },
      overallWellness: aiResult.overallWellness,
    });
  } catch (error) {
    console.error("AI Insights Error:", error);
    res.status(500).json({ message: "Failed to fetch AI insights", error: error.message });
  }
};
