import nodemailer from "nodemailer";

const sendEmail = async (options) => {
  try {
    const to = options.to || options.email;
    const text = options.text || options.message;

    if (!to) {
      throw new Error("No recipient email provided");
    }

    console.log("🟢 Sending email to:", to);
    console.log("📧 EMAIL_USER:", process.env.EMAIL_USER);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_USER,
        // remove spaces just in case the App Password was copied with spaces
        pass: process.env.EMAIL_PASS.replace(/\s/g, ""),
      },
    });

    const mailOptions = {
      from: `"CareSync Support" <${process.env.EMAIL_USER}>`,
      to,
      subject: options.subject || "CareSync Notification",
      text,
      html: options.html || undefined,
    };

    const info = await transporter.sendMail(mailOptions);

    console.log("✅ Email sent successfully");
    console.log("📨 Message ID:", info.messageId);
    console.log("📨 Response:", info.response);

    return info;
  } catch (error) {
    console.error("❌ Email sending error:", error);
    throw error;
  }
};

export default sendEmail;
