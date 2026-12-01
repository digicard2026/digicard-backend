const mongoose = require("mongoose");

const SubscriptionPlanSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    planName: { type: String, trim: true },
    duration: { type: String, enum: ["monthly", "yearly"] },

    selectedPrice: { type: Number, required: true },
    selectedDurationDays: { type: Number, required: true },

    status: {
      type: String,
      enum: ["pending", "cancelled", "completed"],
      default: "pending",
    },
     razorpayOrderId: { type: String }, // Razorpay order ID
    paymentStatus: { 
      type: String,
      enum: ["pending", "success", "failed"],
      default: "pending"
    },
    transactionId: { type: String }, // Razorpay payment ID
    purchasedAddons: [{ type: String, lowercase: true, trim: true }],
    unlockedFields: [{ type: String, trim: true }]
  },
  { timestamps: true }
);

module.exports = mongoose.model("SubscriptionPlan", SubscriptionPlanSchema);
