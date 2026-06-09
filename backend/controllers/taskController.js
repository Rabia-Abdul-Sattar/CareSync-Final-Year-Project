import Task from "../models/Task.js";
import User from "../models/User.js";
import FamilyGroup from "../models/FamilyGroup.js";
import sendEmail from "../utils/sendEmail.js";
import { getIO } from "../socket/socket.js";

/* =====================================================
🤖 GROQ AI — SMART TASK ASSIGNMENT
===================================================== */

const findBestUserAI = async (family) => {
  if (!family) return null;

  const members = await User.find({
    _id: { $in: family.members },
    isAvailable: true,
  });

  if (!members || members.length === 0) return null;

  const membersWithContext = await Promise.all(
    members.map(async (member) => {
      const tasks = await Task.find({
        assignedTo: member._id,
        family: family._id,
        status: { $ne: "Completed" },
      });

      const overdueCount = tasks.filter(
        (t) => t.dueDate && new Date(t.dueDate) < new Date()
      ).length;

      const urgentCount = tasks.filter(
        (t) => t.priority === "Urgent" || t.priority === "High"
      ).length;

      return {
        id: member._id.toString(),
        name: member.name,
        activeTasks: tasks.length,
        overdueTasks: overdueCount,
        urgentTasks: urgentCount,
      };
    })
  );

  const prompt = `You are a smart family task manager AI. Based on the workload data below, pick the BEST family member to assign a new task to.

FAMILY MEMBERS WORKLOAD:
${JSON.stringify(membersWithContext, null, 2)}

Rules:
- Prefer members with fewer active tasks
- Penalize members with overdue or urgent tasks
- Give a clear one-sentence reason for your choice

Respond ONLY with valid JSON (no markdown, no backticks):
{
  "suggestedMemberId": "<member id>",
  "reason": "<one sentence explanation>"
}`;

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
    }),
  });

  const data = await response.json();

  if (data.error) {
    throw new Error(`Groq API Error: ${data.error.message}`);
  }

  const rawText = data.choices[0].message.content;
  const clean = rawText.replace(/```json|```/g, "").trim();
  const aiResult = JSON.parse(clean);

  const selectedMember = members.find(
    (m) => m._id.toString() === aiResult.suggestedMemberId
  );

  if (!selectedMember) {
    const fallback = membersWithContext.sort((a, b) => a.activeTasks - b.activeTasks)[0];
    const fallbackUser = members.find((m) => m._id.toString() === fallback.id);
    return {
      user: fallbackUser,
      reason: {
        score: fallback.activeTasks,
        activeTasks: fallback.activeTasks,
        message: `Assigned to ${fallbackUser.name} (fallback: fewest active tasks)`,
      },
    };
  }

  const memberData = membersWithContext.find((m) => m.id === aiResult.suggestedMemberId);

  return {
    user: selectedMember,
    reason: {
      score: memberData?.activeTasks || 0,
      activeTasks: memberData?.activeTasks || 0,
      message: aiResult.reason,
    },
  };
};

/* =====================================================
🚀 CREATE TASK
===================================================== */

export const createTask = async (req, res) => {
  try {
    const { title, description, priority, dueDate, familyId } = req.body;

    if (!req.user) {
      return res.status(401).json({ message: "User not authenticated" });
    }

    if (!title || !familyId) {
      return res.status(400).json({ message: "Title and Family ID are required" });
    }

    const familyObj = await FamilyGroup.findOne({
      _id: familyId,
      members: req.user._id,
    });

    if (!familyObj) {
      return res.status(403).json({ message: "You are not part of this family" });
    }

    const aiResult = await findBestUserAI(familyObj);

    if (!aiResult || !aiResult.user) {
      return res.status(400).json({ message: "No available users to assign task" });
    }

    let task = await Task.create({
      family: familyObj._id,
      assignedBy: req.user._id,
      assignedTo: aiResult.user._id,
      title,
      description,
      priority,
      dueDate: dueDate ? new Date(dueDate) : null,
      aiExplanation: aiResult.reason,
    });

    task = await task.populate("assignedTo", "name email isAvailable");
    task = await task.populate("assignedBy", "name email");

    // ⚡ SOCKET
    try {
      const io = getIO();
      io.to(familyId).emit("taskCreated", task);
    } catch (err) {
      console.error("Socket error:", err.message);
    }

    // 📧 EMAIL
    try {
      await sendEmail({
        email: aiResult.user.email,
        subject: "New Task Assigned",
        message: `
Hello ${aiResult.user.name},

You have been assigned a new task.

Title: ${title}
Priority: ${priority || "Medium"}
Due Date: ${dueDate || "Not specified"}

🤖 AI Reason: ${aiResult.reason.message}

CareSync AI System
`,
      });
    } catch (emailError) {
      console.error("❌ Email failed:", emailError);
    }

    res.status(201).json({
      success: true,
      message: "Task created successfully",
      task,
    });
  } catch (error) {
    console.error("Create Task Error:", error);
    res.status(500).json({
      success: false,
      message: "Server error while creating task",
      error: error.message,
    });
  }
};

/* =====================================================
📊 GET FAMILY TASKS
===================================================== */

export const getFamilyTasks = async (req, res) => {
  try {
    const { familyId } = req.params;

    const familyObj = await FamilyGroup.findOne({
      _id: familyId,
      members: req.user._id,
    });

    if (!familyObj) {
      return res.status(403).json({ message: "Not authorized" });
    }

    const tasks = await Task.find({ family: familyId })
      .populate("assignedTo", "name email isAvailable")
      .populate("assignedBy", "name email")
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: tasks.length, tasks });
  } catch (error) {
    console.error("Get Family Tasks Error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch family tasks" });
  }
};

/* =====================================================
🔄 UPDATE TASK STATUS
===================================================== */

export const updateTaskStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const task = await Task.findById(req.params.taskId);

    if (!task) return res.status(404).json({ message: "Task not found" });

    if (task.assignedTo.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Not authorized" });
    }

    task.status = status;
    await task.save();

    try {
      const io = getIO();
      io.to(task.family.toString()).emit("taskUpdated", task);
    } catch (err) {
      console.error("Socket error:", err.message);
    }

    res.json({ success: true, task });
  } catch (error) {
    console.error("Update Task Status Error:", error);
    res.status(500).json({ success: false, message: "Failed to update task status" });
  }
};

/* =====================================================
✏️ UPDATE TASK
===================================================== */

export const updateTask = async (req, res) => {
  try {
    const { title, description, priority, dueDate } = req.body;
    const task = await Task.findById(req.params.taskId);

    if (!task) return res.status(404).json({ message: "Task not found" });

    const familyObj = await FamilyGroup.findOne({
      _id: task.family,
      members: req.user._id,
    });

    if (!familyObj) return res.status(403).json({ message: "Not authorized" });

    if (title) task.title = title;
    if (description) task.description = description;
    if (priority) task.priority = priority;
    if (dueDate) task.dueDate = new Date(dueDate);

    await task.save();
    res.json({ success: true, task });
  } catch (error) {
    console.error("Update Task Error:", error);
    res.status(500).json({ success: false, message: "Failed to update task" });
  }
};

/* =====================================================
🗑 DELETE TASK
===================================================== */

export const deleteTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.taskId);

    if (!task) return res.status(404).json({ message: "Task not found" });

    const familyObj = await FamilyGroup.findOne({
      _id: task.family,
      members: req.user._id,
    });

    if (!familyObj) return res.status(403).json({ message: "Not authorized" });

    await task.deleteOne();
    res.json({ success: true, message: "Task deleted successfully" });
  } catch (error) {
    console.error("Delete Task Error:", error);
    res.status(500).json({ success: false, message: "Failed to delete task" });
  }
};

/* =====================================================
👤 GET USER TASKS
===================================================== */

export const getUserTasks = async (req, res) => {
  try {
    const userId = req.user._id;

    const tasks = await Task.find({ assignedTo: userId })
      .populate("assignedTo", "name email isAvailable")
      .populate("assignedBy", "name email")
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, count: tasks.length, tasks });
  } catch (error) {
    console.error("Get User Tasks Error:", error);
    res.status(500).json({ success: false, message: "Failed to fetch user tasks" });
  }
};
