const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const nodemailer = require("nodemailer"); // (used by createTransport util)
const User = require("../models/user.model");
const {
  createTransport,
  createResetEmailTemplate,
  // verifyEmailToken, // not used here
} = require("../utils/email.util");

const {
  createUser,
  findUserByEmail,
  findUserById,
  isValidEmail,
  isValidPassword,
  hashPassword,
  generateResetToken,
  verifyToken,
} = require("../services/user-service");

const JWT_SECRET = process.env.JWT_SECRET;
const FRONTEND_URL = process.env.FRONTEND_URL || "";

// -------------------- SIGN UP --------------------
// exports.signUp = async (req, res) => {
//   try {
//     const { email, password, confirmPassword, selectedPlan } = req.body;

//     if (!email || !password || !confirmPassword)
//       return res.status(400).json({ error: "Email, password, and confirm password are required." });

//     if (!isValidEmail(email))
//       return res.status(400).json({ error: "Invalid email format." });

//     if (!isValidPassword(password))
//       return res.status(400).json({
//         error:
//           "Password must be at least 8 characters long and include uppercase, lowercase, number, and a special character.",
//       });

//     if (password !== confirmPassword)
//       return res.status(400).json({ error: "Passwords do not match." });

//     // createUser service should handle duplicate email and hashing.
//     const user = await createUser({ email, password, selectedPlan });

//     // ensure isVerified default is false (handled in model) but just in case:
//     if (typeof user.isVerified === "undefined") {
//       user.isVerified = false;
//       await user.save();
//     }

//     // send verification email (will set token & expiry and save user again)
//     await sendVerificationEmail(user);

//     return res.status(201).json({
//       message: "User registered successfully. Please check your email to verify your account.",
//       user: {
//         _id: user._id,
//         email: user.email,
//         role: user.role,
//         registrationComplete: user.registrationComplete,
//       },
//     });
//   } catch (err) {
//     console.error("Sign-up error:", err);
//     if (err.message === "EMAIL_EXISTS") {
//       return res.status(409).json({ error: "Email already exists." });
//     }
//     return res.status(500).json({ error: "Internal Server Error" });
//   }
// };


// -------------------- SIGN UP --------------------
exports.signUp = async (req, res) => {
  try {
    const { email, password, confirmPassword, selectedPlan, createdBy } = req.body;

    if (!email || !password || !confirmPassword)
      return res.status(400).json({ error: "Email, password, and confirm password are required." });

    if (!isValidEmail(email))
      return res.status(400).json({ error: "Invalid email format." });

    if (!isValidPassword(password))
      return res.status(400).json({
        error:
          "Password must be at least 8 characters long and include uppercase, lowercase, number, and a special character.",
      });

    if (password !== confirmPassword)
      return res.status(400).json({ error: "Passwords do not match." });

    // createUser service handles duplicate email, password hashing, and createdBy attribution
    const user = await createUser({ email, password, selectedPlan, createdBy });

    // Generate JWT auth token for instant authenticated session
    const token = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role: user.role || "customer",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    // Keep cookies in sync identical to verifyUser (login)
    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });

    res.cookie("user_id", user._id.toString(), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });

    // -------------------- RESPONSE --------------------
    return res.status(201).json({
      success: true,
      token,
      user_id: user._id.toString(),
      name: user.name || "",
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      email: user.email,
      role: user.role || "customer",
      registrationComplete: user.registrationComplete || true,
      onboardingStep: user.onboardingStep || null,
      message: "User registered successfully.",
      data: {
        _id: user._id,
        email: user.email,
        role: user.role,
        registrationComplete: user.registrationComplete,
        onboardingStep: user.onboardingStep || null,
      },
      user: {
        _id: user._id,
        email: user.email,
        role: user.role,
        registrationComplete: user.registrationComplete,
        onboardingStep: user.onboardingStep || null,
      },
    });
  } catch (err) {
    console.error("Sign-up error:", err);
    if (err.message === "EMAIL_EXISTS") {
      return res.status(409).json({ error: "Email already exists." });
    }
    return res.status(500).json({ error: "Internal Server Error" });
  }
};

// -------------------- SEND VERIFICATION EMAIL --------------------
const sendVerificationEmail = async (user) => {
  const token = jwt.sign(
    { userId: user._id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN }
  );

  user.verificationToken = token;
  await user.save();

  const frontendVerifyLink = `${FRONTEND_URL.replace(/\/$/, "")}/EmailVerify/${token}`;

  const transporter = await createTransport();

  const html = `
    <div style="font-family: Arial, sans-serif; line-height:1.6;">
      <h2>Hello Dear Customer</h2>
      <p>Thanks for registering. Click the button below to verify your email address.</p>
      <p style="margin-top:20px;">
        <a href="${frontendVerifyLink}" style="display:inline-block;padding:10px 18px;background:#2f8fef;color:#fff;text-decoration:none;border-radius:6px;">
          Verify Email
        </a>
      </p>
      <p style="color:#777;font-size:13px;margin-top:18px;">
        This link will expire in 24 hours.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: `"Revayahone" <${process.env.EMAIL_USER}>`,
    to: user.email,
    subject: "Verify Your Email - Revayahone Digital Card",
    html,
  });

  console.log(`Verification email sent to ${user.email}`);
};


// -------------------- RESEND VERIFICATION EMAIL --------------------
exports.resendVerificationEmail = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email required" });

    const user = await findUserByEmail(email);
    if (!user) return res.status(404).json({ error: "User not found" });

    if (user.isEmailVerified) return res.status(400).json({ error: "Email already verified" });

    await sendVerificationEmail(user);
    res.status(200).json({ message: "Verification email resent successfully." });
  } catch (err) {
    console.error("Resend verification email error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
};


exports.verifyEmail = async (req, res) => {
  try {
    const token = req.params.token || req.query.token;
    if (!token) {
      return res.status(400).json({ message: "Token missing" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await User.findOne({
      _id: decoded.userId,
      verificationToken: token,
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired token" });
    }

    user.isEmailVerified = true;
    user.verificationToken = null;
    await user.save();

    return res.status(200).json({
      message: "🎉 Email verified successfully.",
      emailVerified: true,
      role: user.role,
    });

  } catch (error) {
    console.error("verifyEmail Error:", error);
    return res.status(400).json({ message: "Invalid or expired token" });
  }
};

// -------------------- VERIFY USER / LOGIN --------------------
// exports.verifyUser = async (req, res) => {
//   try {
//     const { email, password } = req.body;
//     if (!email || !password)
//       return res.status(400).json({ message: "Email and password are required." });

//     const user = await findUserByEmail(email);
//     if (!user) return res.status(404).json({ message: "Invalid email or password." });

//     // Block login if not verified
//     if (!user.isVerified) {
//       return res.status(403).json({
//         message: "Email not verified. Please verify your email before logging in.",
//       });
//     }

//     const isMatch = await bcrypt.compare(password, user.password);
//     if (!isMatch) return res.status(401).json({ message: "Invalid email or password." });

//     const token = jwt.sign(
//       { userId: user._id, email: user.email, role: user.role || null },
//       JWT_SECRET,
//       { expiresIn: "1d" }
//     );

//     // adjust cookie options as you need (httpOnly true in production)
//     res.cookie("token", token, { httpOnly: false, secure: false, sameSite: "Strict" });

//     res.status(200).json({
//       user_id: user._id.toString(),
//       role: user.role || null,
//       token,
//       registrationComplete: user.registrationComplete || false,
//       message: "Login successful",
//     });
//   } catch (err) {
//     console.error("Verify user error:", err);
//     res.status(500).json({ message: "Internal Server Error" });
//   }
// };

exports.verifyUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    const user = await findUserByEmail(email);
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    // if (!user.isEmailVerified) {
    //   return res.status(403).json({
    //     message: "Email not verified. Please verify your email before logging in.",
    //   });
    // } // TEMPORARY: allows user to login directly

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const token = jwt.sign(
      {
        id: user._id,
        email: user.email,
        role: user.role || null,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    // ✅ KEEP TOKEN NAME AS "token"
    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });

    res.cookie("user_id", user._id.toString(), {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });

    res.status(200).json({
      success: true,
      token,
      user_id: user._id.toString(),
      name: user.name || "",
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      email: user.email,
      role: user.role || null,
      registrationComplete: user.registrationComplete || false,
      onboardingStep: user.onboardingStep || null,
      pendingOnboardingInvoice: user.pendingOnboardingInvoice || null,
      message: "Login successful",
    });

  } catch (err) {
    console.error("Verify user error:", err);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

const hashResetToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

const verifyResetJwt = (token) => {
  try {
    return verifyToken(token, JWT_SECRET);
  } catch (err) {
    if (
      err instanceof jwt.TokenExpiredError ||
      err instanceof jwt.JsonWebTokenError ||
      err.message === "JWT secret is required"
    ) {
      return null;
    }
    throw err;
  }
};

// -------------------- FORGOT PASSWORD --------------------
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email is required." });

    const user = await findUserByEmail(email);
    if (!user) return res.status(200).json({ message: "If the email exists, a password reset link has been sent." });

    const resetToken = generateResetToken(user._id, JWT_SECRET);
    user.resetPasswordTokenHash = hashResetToken(resetToken);
    user.resetPasswordExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();

    const resetLink = `${FRONTEND_URL.replace(/\/$/, "")}/reset-password?resetToken=${resetToken}`;
    const transporter = await createTransport();

    await transporter.sendMail({
      from: `"Dg_card" <${process.env.EMAIL_USER}>`,
      to: user.email,
      subject: "Password Reset Request - Dg_card",
      html: createResetEmailTemplate(resetLink, user),
    });

    console.log(`Password reset email sent to: ${user.email}`);

    res.status(200).json({ message: "Reset password link has been sent to your email successfully." });
  } catch (err) {
    console.error("Forgot password error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

// -------------------- VERIFY RESET TOKEN --------------------
exports.verifyResetToken = async (req, res) => {
  try {
    const { resetToken } = req.params;
    if (!resetToken) {
      return res.status(400).json({ error: "Reset token is required." });
    }

    const payload = verifyResetJwt(resetToken);
    if (!payload?.userId) {
      return res.status(400).json({ error: "Invalid or expired reset token." });
    }

    const user = await findUserById(payload.userId);
    if (!user) return res.status(404).json({ error: "User not found." });

    const tokenHash = hashResetToken(resetToken);
    const isExpired =
      !user.resetPasswordExpiresAt ||
      new Date(user.resetPasswordExpiresAt).getTime() <= Date.now();
    if (!user.resetPasswordTokenHash || user.resetPasswordTokenHash !== tokenHash || isExpired) {
      return res.status(400).json({ error: "This reset link has already been used or has expired." });
    }

    res.status(200).json({ message: "Reset token is valid." });
  } catch (err) {
    console.error("Verify reset token error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

// -------------------- RESET PASSWORD --------------------
exports.resetPassword = async (req, res) => {
  try {
    const { password, resetToken } = req.body;
    if (!resetToken || !password)
      return res.status(400).json({ error: "Token and password are required." });

    if (!isValidPassword(password))
      return res.status(400).json({
        error: "Password must be at least 8 characters long and include uppercase, lowercase, number and a special character.",
      });

    const payload = verifyResetJwt(resetToken);
    if (!payload?.userId) {
      return res.status(400).json({ error: "Invalid or expired reset token." });
    }

    const existingUser = await findUserById(payload.userId);
    if (!existingUser) return res.status(404).json({ error: "User not found." });

    const hashedPassword = await hashPassword(password);
    const tokenHash = hashResetToken(resetToken);

    const updatedUser = await User.findOneAndUpdate(
      {
        _id: payload.userId,
        resetPasswordTokenHash: tokenHash,
        resetPasswordExpiresAt: { $gt: new Date() },
      },
      {
        $set: {
          password: hashedPassword,
          resetPasswordTokenHash: null,
          resetPasswordExpiresAt: null,
          passwordUpdatedAt: new Date(),
          updatedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(400).json({ error: "This reset link has already been used or has expired." });
    }

    res.status(200).json({ message: "Password reset successfully." });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

exports.markIdentitySelected = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: { onboardingStep: "plan" } },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    return res.status(200).json({ success: true, onboardingStep: user.onboardingStep });
  } catch (error) {
    console.error("Could not save identity selection:", error);
    return res.status(500).json({ success: false, message: "Could not save onboarding progress." });
  }
};

exports.saveOnboardingInvoice = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    const invoice = req.body && req.body.invoice;
    const basePrice = Number(invoice && invoice.basePrice);
    const totalPrice = Number(invoice && invoice.totalPrice);
    if (
      !invoice ||
      typeof invoice.planName !== "string" ||
      !invoice.planName.trim() ||
      !Number.isFinite(basePrice) ||
      basePrice < 0 ||
      !Number.isFinite(totalPrice) ||
      totalPrice < 0 ||
      !Array.isArray(invoice.addons)
    ) {
      return res.status(400).json({ success: false, message: "A valid plan invoice is required." });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const pendingOnboardingInvoice = {
      planName: invoice.planName.trim(),
      billingCycle: invoice.billingCycle === "yearly" ? "yearly" : "monthly",
      basePrice,
      addons: invoice.addons,
      totalPrice,
      userEmail: user.email,
    };
    user.onboardingStep = "invoice";
    user.pendingOnboardingInvoice = pendingOnboardingInvoice;
    await user.save();

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Could not save onboarding invoice:", error);
    return res.status(500).json({ success: false, message: "Could not save your plan invoice." });
  }
};

exports.markOnboardingCompleted = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ success: false, message: "Authentication required." });
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      {
        $set: { onboardingStep: "completed" },
        $unset: { pendingOnboardingInvoice: 1 },
      },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    return res.status(200).json({ success: true, onboardingStep: user.onboardingStep });
  } catch (error) {
    console.error("Could not save onboarding completion:", error);
    return res.status(500).json({ success: false, message: "Could not save onboarding progress." });
  }
};

// -------------------- GET USER BY ID --------------------
exports.getUserById = async (req, res) => {
  try {
    const user = await findUserById(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found." });

    let firstName = user.firstName || "";
    let lastName = user.lastName || "";
    let name = user.name || "";

    if (!firstName && name) {
      const parts = name.trim().split(/\s+/);
      firstName = parts[0] || "";
      lastName = parts.slice(1).join(" ") || "";
    }

    // If User model doesn't have names, check if the user has created a card
    if (!firstName) {
      try {
        const Card = require("../models/card.model");
        const latestCard = await Card.findOne({ createdBy: user._id }).sort({ updatedAt: -1, createdAt: -1 });
        if (latestCard) {
          firstName = latestCard.firstName || "";
          lastName = latestCard.lastName || "";
          if (!name) {
            name = `${firstName} ${lastName}`.trim();
          }
        }
      } catch (cardErr) {
        console.warn("Could not fetch card for user initials:", cardErr.message);
      }
    }

    res.status(200).json({
      _id: user._id,
      name: name || (firstName ? `${firstName} ${lastName}`.trim() : "") || "",
      firstName: firstName || "",
      lastName: lastName || "",
      first_name: firstName || name || "",
      last_name: lastName || "",
      email: user.email,
      role: user.role,
      phoneNumber: user.phoneNumber || "",
      profile_url: user.profile_url || ""
    });
  } catch (err) {
    console.error("Get user by ID error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

// -------------------- LOGOUT --------------------
exports.logout = (req, res) => {
  res.clearCookie("token", { httpOnly: true, secure: false, sameSite: "Strict" });
  res.status(200).json({ message: "Logged out successfully" });
};

// -------------------- UPDATE ROLE & REGISTRATION STATUS --------------------
exports.updateUserRoleAndComplete = async (req, res) => {
  try {
    const { id } = req.params;
    const { role, registrationComplete } = req.body;

    if (!id) return res.status(400).json({ message: "User ID is required" });

    // Close privilege escalation vulnerability:
    // Disallow elevating to 'admin' unless caller is already an authenticated admin
    if (role === "admin") {
      if (!req.user || req.user.role !== "admin") {
        return res.status(403).json({ message: "Forbidden: Cannot assign admin role without admin privileges" });
      }
    }

    // Only allow known platform roles
    const allowedRoles = ["partner", "franchise", "customer", "admin", ""];
    if (role !== undefined && !allowedRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid role specified" });
    }

    const updateFields = {};
    if (role !== undefined) updateFields.role = role;
    if (typeof registrationComplete === "boolean") updateFields.registrationComplete = registrationComplete;

    const updatedUser = await User.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { new: true }
    );

    if (!updatedUser) return res.status(404).json({ message: "User not found" });

    res.status(200).json({
      message: "User role and registration status updated successfully",
      user: {
        _id: updatedUser._id,
        email: updatedUser.email,
        role: updatedUser.role,
        registrationComplete: updatedUser.registrationComplete
      },
    });
  } catch (error) {
    console.error("Error updating user:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

exports.autoCreateUserForCard = async (req, res) => {
  try {
    const { email, selectedPlan } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, error: "Email is required." });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({ success: false, error: "Invalid email format." });
    }

    // Check if user already exists
    let user = await findUserByEmail(email);
    if (!user) {
      // create new user with random password
      const randomPassword = crypto.randomBytes(6).toString("hex"); // temp password
      user = await createUser({ email, password: randomPassword, selectedPlan });

      // send verification email
      await sendVerificationEmail(user);

      return res.status(201).json({
        success: true,
        exists: false,
        message: "User created successfully. Choose a plan to continue.",
        data: user,
      });
    } else {
      return res.status(200).json({
        success: true,
        exists: true,
        message: "User already exists.",
        data: user,
      });
    }
  } catch (err) {
    console.error("Auto-create user error:", err);
    return res.status(500).json({ success: false, error: "Internal Server Error" });
  }
};
