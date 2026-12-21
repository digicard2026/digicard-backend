 const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    // Basic User Info (Signup)
    name: { type: String },
    firstName: { type: String },
    lastName: { type: String },
    profile_url: { type: String, default: "" },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
     isEmailVerified: {
      type: Boolean,
      default: false,
    },

    verificationToken: {
      type: String,
      default: null,
    },

    verificationTokenExpires: {
      type: Date,
      default: null,
    },
    resetPasswordTokenHash: {
      type: String,
      default: null,
    },
    resetPasswordExpiresAt: {
      type: Date,
      default: null,
    },
    passwordUpdatedAt: {
      type: Date,
      default: null,
    },
    phoneNumber: { type: String },

  
    role: {
      type: String,
      enum: ["admin", "franchise", "partner","customer",""],
      default: ""
    },

    
    // franchisePartner: {
    //   type: mongoose.Schema.Types.ObjectId,
    //   ref: "FranchisePartner",
    // },

    // Account Status
    isActive: { type: Boolean, default: true },
    registrationComplete: { type: Boolean, default: false },
    onboardingStep: {
      type: String,
      enum: ["identity", "plan", "invoice", "completed"],
    },
    pendingOnboardingInvoice: { type: mongoose.Schema.Types.Mixed, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

    // Metadata
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: "users",
  }
);
module.exports = mongoose.model("User", userSchema);
