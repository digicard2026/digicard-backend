const { 
  getUserSubscriptionStatus,
  getSubscriptionWithDetails,
  getUserSubscriptionHistory,
  canUserSubscribe,
  getUserPlanDetailsByUserId,
  updateUserSubscriptionPlan,
  updateTrialPlanSelection
} = require("../services/subscription-service");

// Your existing function - unchanged
exports.getSubscriptionStatus = async (req, res) => {
  try {
    console.log("🔍 req.user =>", req.user);

    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated (req.user missing)",
      });
    }

    const userId = req.user.id;

    const subscriptionData = await getUserSubscriptionStatus(userId);

    return res.status(200).json({
      success: true,
      data: subscriptionData,
    });
  } catch (error) {
    console.error("Subscription Status Error:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// NEW: Get subscription details
exports.getSubscriptionDetails = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }

    const userId = req.user.id;
    const result = await getSubscriptionWithDetails(userId);

    return res.status(200).json(result);
  } catch (error) {
    console.error("Subscription Details Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// NEW: Get subscription history
exports.getSubscriptionHistory = async (req, res) => {
  try {
    let userId = req.user && req.user.id;
    if (!userId && req.query) {
      if (req.query.userId && mongoose.Types.ObjectId.isValid(req.query.userId)) {
        userId = req.query.userId;
      } else if (req.query.email) {
        const User = require("../models/user.model");
        const user = await User.findOne({ email: req.query.email.trim().toLowerCase() });
        if (user) userId = user._id;
      }
    }

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }

    const result = await getUserSubscriptionHistory(userId);

    return res.status(200).json(result);
  } catch (error) {
    console.error("Subscription History Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// NEW: Check subscription eligibility
exports.checkSubscriptionEligibility = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }

    const userId = req.user.id;
    const result = await canUserSubscribe(userId);

    return res.status(200).json(result);
  } catch (error) {
    console.error("Subscription Eligibility Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};






exports.getUserPlanDetails = async (req, res) => {
  try {
    const { userId } = req.params;

    const result = await getUserPlanDetailsByUserId(userId);

    res.status(200).json(result);
  } catch (error) {
    console.error("Get user plan details error:", error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.updateUserPlan = async (req, res) => {
  try {
    const { userId, email, planName, planCategory, billingCycle, price, selectedAddons } = req.body;
    const effectiveUserId = (req.user && req.user.id) || userId;

    if (!effectiveUserId && !email) {
      return res.status(400).json({
        success: false,
        message: "User identifier (userId or email) is required",
      });
    }

    const result = await updateUserSubscriptionPlan({
      userId: effectiveUserId,
      email,
      planName,
      planCategory,
      billingCycle,
      price,
      selectedAddons,
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error("Update User Plan Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.saveTrialPlanSelection = async (req, res) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({
        success: false,
        message: "User not authenticated",
      });
    }

    const { planName, billingCycle, selectedAddons = [] } = req.body;
    const result = await updateTrialPlanSelection({
      userId: req.user.id,
      planName,
      billingCycle,
      selectedAddons,
    });

    return res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    console.error("Save Trial Plan Selection Error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Could not save your trial plan",
    });
  }
};



