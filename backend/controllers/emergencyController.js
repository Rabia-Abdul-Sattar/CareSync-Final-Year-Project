import Emergency from "../models/EmergencyAlert.js";
import Family from "../models/FamilyGroup.js";

/**
 * 🚨 Send Emergency Alert
 */
export const sendEmergencyAlert = async (req, res) => {
  try {
    const { message } = req.body;
    const userId = req.user._id;

    if (!message || message.trim() === "") {
      return res.status(400).json({ message: "Message is required" });
    }

    const family = await Family.findOne({
      $or: [
        { createdBy: userId },
        { members: userId }
      ],
    });

    console.log("👨‍👩‍👧 Family found:", family?._id, family?.name);

    if (!family) {
      return res.status(404).json({
        message: "No family group found. Please join or create a family group first."
      });
    }

    const emergency = await Emergency.create({
      familyId: family._id,
      sender: userId,
      message: message.trim(),
      readBy: [],
    });

    await emergency.populate("sender", "name email");

    res.status(201).json({
      message: "Emergency alert sent successfully",
      emergency,
    });
  } catch (error) {
    console.error("sendEmergencyAlert error:", error);
    res.status(500).json({
      message: "Error sending emergency alert",
      error: error.message,
    });
  }
};

/**
 * 🔔 Get Notifications
 */
export const getEmergencyNotifications = async (req, res) => {
  try {
    const userId = req.user._id;
    console.log("👤 Fetching notifications for userId:", userId);

    const family = await Family.findOne({
      $or: [
        { createdBy: userId },
        { members: userId }
      ],
    });

    console.log("👨‍👩‍👧 Family found:", family?._id, family?.name);

    if (!family) {
      return res.status(200).json({ emergencies: [] });
    }

    const emergencies = await Emergency.find({
      familyId: family._id,
    })
      .populate("sender", "name email")
      .sort({ createdAt: -1 })
      .limit(50);

    console.log("🚨 Emergencies found:", emergencies.length);

    res.status(200).json({ emergencies });
  } catch (error) {
    console.error("getEmergencyNotifications error:", error);
    res.status(500).json({
      message: "Error fetching notifications",
      error: error.message,
    });
  }
};

/**
 * ✅ Mark Emergency As Read
 */
export const markEmergencyAsRead = async (req, res) => {
  try {
    const { emergencyId } = req.params;
    const userId = req.user._id;

    const emergency = await Emergency.findById(emergencyId);
    if (!emergency) {
      return res.status(404).json({ message: "Emergency not found" });
    }

    const alreadyRead = emergency.readBy.some(
      (id) => id.toString() === userId.toString()
    );

    if (!alreadyRead) {
      emergency.readBy.push(userId);
      await emergency.save();
    }

    res.status(200).json({ message: "Marked as read" });
  } catch (error) {
    console.error("markEmergencyAsRead error:", error);
    res.status(500).json({
      message: "Error updating read status",
      error: error.message,
    });
  }
};

/**
 * 🛑 Resolve Emergency
 */
export const resolveEmergency = async (req, res) => {
  try {
    const { emergencyId } = req.params;

    const emergency = await Emergency.findById(emergencyId);
    if (!emergency) {
      return res.status(404).json({ message: "Emergency not found" });
    }

    emergency.isResolved = true;
    await emergency.save();

    res.status(200).json({ message: "Emergency resolved successfully" });
  } catch (error) {
    console.error("resolveEmergency error:", error);
    res.status(500).json({
      message: "Error resolving emergency",
      error: error.message,
    });
  }
};
/**
 * 🗑️ Delete Emergency Alert
 */
export const deleteEmergency = async (req, res) => {
  try {
    const { emergencyId } = req.params;
    const userId = req.user._id;

    const emergency = await Emergency.findById(emergencyId);
    if (!emergency) {
      return res.status(404).json({ message: "Emergency not found" });
    }

    // Only the sender can delete this alert
    if (emergency.sender.toString() !== userId.toString()) {
      return res.status(403).json({ message: "You are not authorized to delete this alert." });
    }

    await Emergency.findByIdAndDelete(emergencyId);
    res.status(200).json({ message: "Alert deleted successfully" });
  } catch (error) {
    console.error("deleteEmergency error:", error);
    res.status(500).json({ message: "Error deleting alert", error: error.message });
  }
};