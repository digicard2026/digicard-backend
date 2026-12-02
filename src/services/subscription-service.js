const mongoose = require("mongoose");
const UserSubscription = require("../models/user-subscription.model");
const SubscriptionPlan = require("../models/subscriptionPlan.model");
const Plan = require("../models/plan.model");
const User = require("../models/user.model");
const Card = require("../models/card.model");

const MASTER_PLANS = {
  personal: { name: 'Personal', displayName: 'DI - Individuals', category: 'personal' },
  business: { name: 'Business', displayName: 'DI - Working Professionals', category: 'business' },
  businesspremium: { name: 'BusinessPremium', displayName: 'DI - Service Providers', category: 'business premium' },
  professionals: { name: 'Professionals', displayName: 'DI - Professionals', category: 'professionals' },
  professionalpro: { name: 'ProfessionalPro', displayName: 'DI - Professional Pro', category: 'professionalpro' },
  entrepreneurials: { name: 'Entrepreneurials', displayName: 'DI - Entrepreneurials', category: 'entrepreneurials' },
  entrepreneurialsmulti: { name: 'EntrepreneurialsMulti', displayName: 'DI - Entrepreneurials - Multi Activities', category: 'entrepreneurialsmulti' },
  corporatebusiness: { name: 'CorporateBusiness', displayName: 'DI - Business', category: 'corporatebusiness' },
  team: { name: 'Team', displayName: 'DI - Team', category: 'team' },
  miniwebsite: { name: 'MiniWebsite', displayName: 'DP - Mini Website', category: 'miniwebsite' }
};

const normalizePlanKey = (raw = "") => {
  if (!raw) return "personal";
  const cleaned = String(raw).replace(/[\s\-_]/g, '').toLowerCase();
  if (cleaned === "free") return "free";
  if (cleaned.includes("miniwebsite") || cleaned.includes("website")) return "miniwebsite";
  if (cleaned.includes("team")) return "team";
  if (cleaned.includes("corporate")) return "corporatebusiness";
  if (cleaned.includes("multiactivit") || cleaned.includes("multi")) return "entrepreneurialsmulti";
  if (cleaned.includes("entrepreneur")) return "entrepreneurials";
  if (cleaned.includes("professionalpro")) return "professionalpro";
  if (cleaned.includes("workingprofessional") || cleaned.includes("working")) return "business";
  if (cleaned.includes("professional")) return "professionals";
  if (cleaned.includes("serviceprovider") || cleaned.includes("businesspremium") || cleaned.includes("premium")) return "businesspremium";
  if (cleaned.includes("business")) return "business";
  if (cleaned.includes("personal") || cleaned.includes("individual")) return "personal";
  return "personal";
};

const syncUserCardsToPlan = async (userId, planName, emailFallback = "") => {
  const user = await User.findById(userId);
  const email = (user?.email || emailFallback).trim().toLowerCase();
  const cardFilters = [{ userId }, { createdBy: userId }];

  if (mongoose.Types.ObjectId.isValid(userId)) {
    cardFilters.push({ createdBy: new mongoose.Types.ObjectId(userId) });
  }
  if (email) {
    cardFilters.push({ email }, { userEmail: email });
  }

  await Card.updateMany(
    { $or: cardFilters },
    { $set: { isTrialCard: false, cardType: planName } }
  );
};
exports.syncUserCardsToPlan = syncUserCardsToPlan;

const activateDuePaidSubscriptionForUser = async (userId, now = new Date()) => {
  await UserSubscription.updateMany(
    {
      userId,
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success",
      endDate: { $lte: now }
    },
    { $set: { status: "expired" } }
  );

  const scheduled = await UserSubscription.findOne({
    userId,
    activationScheduled: true,
    status: "pending",
    paymentStatus: "success",
    startDate: { $lte: now },
    endDate: { $gt: now }
  }).sort({ createdAt: -1 });

  if (!scheduled) return null;

  const activated = await UserSubscription.findOneAndUpdate(
    {
      _id: scheduled._id,
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success",
      startDate: { $lte: now },
      endDate: { $gt: now }
    },
    { $set: { status: "active" } },
    { new: true }
  );

  if (!activated) return null;

  await UserSubscription.updateMany(
    {
      userId,
      status: "active",
      _id: { $ne: activated._id },
      endDate: { $lte: activated.startDate }
    },
    { $set: { status: "expired" } }
  );

  try {
    await syncUserCardsToPlan(userId, activated.planName);
  } catch (error) {
    console.error("Could not update cards when scheduled plan started:", error);
  }

  return activated;
};

exports.activateDuePaidSubscriptions = async () => {
  const now = new Date();
  await UserSubscription.updateMany(
    {
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success",
      endDate: { $lte: now }
    },
    { $set: { status: "expired" } }
  );

  const dueUserIds = await UserSubscription.distinct("userId", {
    activationScheduled: true,
    status: "pending",
    paymentStatus: "success",
    startDate: { $lte: now },
    endDate: { $gt: now }
  });

  for (const userId of dueUserIds) {
    try {
      await activateDuePaidSubscriptionForUser(userId, now);
    } catch (error) {
      console.error(`Could not activate scheduled paid plan for user ${userId}:`, error);
    }
  }

  return dueUserIds.length;
};

// Get active subscription status with full plan details
exports.getUserSubscriptionStatus = async (userId) => {
  let queryUserId = userId;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    const user = await User.findOne({ email: String(userId).trim().toLowerCase() });
    if (user) queryUserId = user._id;
  }

  const now = new Date();
  await activateDuePaidSubscriptionForUser(queryUserId, now);
  const scheduledPaidPlan = await UserSubscription.findOne({
    userId: queryUserId,
    activationScheduled: true,
    status: "pending",
    paymentStatus: "success",
    startDate: { $gt: now },
    endDate: { $gt: now }
  }).sort({ createdAt: -1 });

  if (scheduledPaidPlan) {
    const activeTrial = await UserSubscription.findOne({
      userId: queryUserId,
      status: "active",
      paymentStatus: "free_trial",
      endDate: { $gt: now }
    }).sort({ createdAt: -1 });

    if (activeTrial) {
      const scheduledAddons = scheduledPaidPlan.purchasedAddons || [];
      const scheduledFields = scheduledPaidPlan.unlockedFields || [];
      const trialAddons = activeTrial.purchasedAddons || [];
      const trialFields = activeTrial.unlockedFields || [];
      const entitlementsChanged =
        String(activeTrial.planId || "") !== String(scheduledPaidPlan.planId || "") ||
        activeTrial.planName !== scheduledPaidPlan.planName ||
        activeTrial.planCategory !== scheduledPaidPlan.planCategory ||
        activeTrial.duration !== scheduledPaidPlan.duration ||
        !activeTrial.trialPlanLocked ||
        activeTrial.trialPlanOrderId !== scheduledPaidPlan.razorpayOrderId ||
        JSON.stringify(trialAddons) !== JSON.stringify(scheduledAddons) ||
        JSON.stringify(trialFields) !== JSON.stringify(scheduledFields);

      if (entitlementsChanged) {
        activeTrial.planId = scheduledPaidPlan.planId;
        activeTrial.planName = scheduledPaidPlan.planName;
        activeTrial.planCategory = scheduledPaidPlan.planCategory;
        activeTrial.duration = scheduledPaidPlan.duration;
        activeTrial.purchasedAddons = scheduledAddons;
        activeTrial.unlockedFields = scheduledFields;
        activeTrial.trialPlanLocked = true;
        activeTrial.trialPlanOrderId = scheduledPaidPlan.razorpayOrderId;
        await activeTrial.save();
      }
    }
  }

  let subscription = await UserSubscription.findOne({
    userId: queryUserId,
    status: { $in: ["active", "expired", "cancelled"] }
  })
    .sort({ createdAt: -1 })
    .populate("planId");

  if (!subscription) {
    subscription = await UserSubscription.findOne({
      userId: queryUserId,
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success"
    })
      .sort({ createdAt: -1 })
      .populate("planId");
  }

  if (!subscription) {
    return {
      hasSubscription: false,
      planId: null,
      planName: null,
      planType: null,
      planDisplayName: null,
      planCategory: null,
      price: 0,
      subscriptionPlanId: null,
      startDate: null,
      endDate: null,
      daysLeft: 0,
      status: "inactive",
      amountPaid: 0,
      paymentId: null,
      paymentStatus: null,
      isTrial: false,
      activationScheduled: false,
      hasScheduledPaidPlan: false,
      scheduledPlanName: null,
      trialPlanLocked: false,
      lockedPlanName: null,
      lockedAddons: [],
      scheduledPlan: null,
      trialDaysLeft: 0,
      purchasedAddons: [],
      unlockedFields: [],
      plan: null,
      message: "No subscription found",
    };
  }

  const endDate = new Date(subscription.endDate);

  const diffMs = endDate - now;
  const isScheduled = subscription.activationScheduled && subscription.status === "pending";
  const daysLeft = isScheduled ? 0 : Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  const isExpired = !isScheduled && (
    diffMs <= 0 ||
    subscription.status === "expired" ||
    subscription.status === "cancelled"
  );

  const rawKey =
    subscription.planName ||
    (subscription.planId && (subscription.planId.displayName || subscription.planId.name)) ||
    subscription.planCategory ||
    "Personal";

  const canonicalKey = normalizePlanKey(rawKey);
  const master = MASTER_PLANS[canonicalKey] || MASTER_PLANS.personal;
  const resolvedPlanName = master.name;

  const resolvedPrice =
    subscription.amountPaid ||
    (subscription.planId && subscription.planId.price) ||
    0;

  const isTrial = Boolean(
    subscription.paymentStatus !== "success" &&
    subscription.paymentStatus !== "paid" &&
    (subscription.paymentStatus === "free_trial" || (!subscription.amountPaid && !subscription.paymentId))
  );
  const isTrialPlanLocked = Boolean(isTrial && !isExpired && subscription.trialPlanLocked);

  return {
    hasSubscription: true,
    planId: subscription.planId?._id || subscription.planId,
    planName: resolvedPlanName,
    planType: resolvedPlanName,
    planDisplayName: master.displayName,
    planCategory: subscription.planCategory || (subscription.planId && subscription.planId.category) || master.category,
    price: resolvedPrice,
    subscriptionPlanId: subscription.subscriptionPlanId,
    startDate: subscription.startDate,
    endDate: subscription.endDate,
    daysLeft: isExpired ? 0 : daysLeft,
    status: isScheduled ? "pending" : isExpired ? "expired" : "active",
    amountPaid: subscription.amountPaid,
    paymentId: subscription.paymentId || null,
    paymentStatus: subscription.paymentStatus || (isTrial ? "free_trial" : "success"),
    isTrial: isTrial,
    activationScheduled: isScheduled,
    hasScheduledPaidPlan: Boolean(scheduledPaidPlan),
    scheduledPlanName: scheduledPaidPlan?.planName || null,
    trialPlanLocked: Boolean(isTrialPlanLocked || scheduledPaidPlan),
    lockedPlanName: scheduledPaidPlan?.planName || (isTrialPlanLocked ? resolvedPlanName : null),
    lockedAddons: scheduledPaidPlan?.purchasedAddons || (isTrialPlanLocked ? subscription.purchasedAddons || [] : []),
    scheduledPlan: scheduledPaidPlan ? {
      planName: scheduledPaidPlan.planName,
      planCategory: scheduledPaidPlan.planCategory,
      startDate: scheduledPaidPlan.startDate,
      endDate: scheduledPaidPlan.endDate,
      duration: scheduledPaidPlan.duration,
      amountPaid: scheduledPaidPlan.amountPaid,
      purchasedAddons: scheduledPaidPlan.purchasedAddons || []
    } : null,
    trialDaysLeft: isTrial ? (isExpired ? 0 : daysLeft) : 0,
    purchasedAddons: subscription.purchasedAddons || [],
    unlockedFields: subscription.unlockedFields || [],
    plan: subscription.planId || null,
  };
};

// NEW: Get subscription with plan details
exports.getSubscriptionWithDetails = async (userId) => {
  try {
    const subscription = await UserSubscription.findOne({ 
      userId, 
      status: "active" 
    }).sort({ createdAt: -1 });

    if (!subscription) {
      return {
        success: false,
        hasSubscription: false,
        message: "No active subscription found"
      };
    }

    // Get plan details
    const plan = await Plan.findById(subscription.planId);
    
    // Get subscription plan details
    const subscriptionPlan = await SubscriptionPlan.findById(subscription.subscriptionPlanId);

    const now = new Date();
    const endDate = new Date(subscription.endDate);
    const diffMs = endDate - now;
    const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    const isExpired = diffMs <= 0;

    return {
      success: true,
      hasSubscription: true,
      subscription: subscription,
      planDetails: plan,
      subscriptionPlanDetails: subscriptionPlan,
      status: isExpired ? "expired" : "active",
      daysLeft: isExpired ? 0 : daysLeft,
      isActive: !isExpired && subscription.status === "active",
      message: isExpired ? "Subscription has expired" : "Subscription is active"
    };
  } catch (error) {
    console.error("Error getting subscription details:", error);
    return {
      success: false,
      hasSubscription: false,
      message: error.message
    };
  }
};

// NEW: Get subscription history
exports.getUserSubscriptionHistory = async (userId) => {
  try {
    const subscriptions = await UserSubscription.find({ userId })
      .sort({ createdAt: -1 })
      .populate('planId')
      .populate('subscriptionPlanId');

    return {
      success: true,
      count: subscriptions.length,
      subscriptions: subscriptions,
      activeSubscriptions: subscriptions.filter(sub => sub.status === "active"),
      expiredSubscriptions: subscriptions.filter(sub => sub.status === "expired"),
      cancelledSubscriptions: subscriptions.filter(sub => sub.status === "cancelled")
    };
  } catch (error) {
    console.error("Error getting subscription history:", error);
    return {
      success: false,
      message: error.message
    };
  }
};

// NEW: Check if user can subscribe
exports.canUserSubscribe = async (userId) => {
  try {
    const activeSubscription = await UserSubscription.findOne({
      userId: userId,
      status: "active",
      endDate: { $gte: new Date() }
    });

    return {
      success: true,
      canSubscribe: !activeSubscription,
      activeSubscription: activeSubscription
    };
  } catch (error) {
    console.error("Error checking subscription eligibility:", error);
    return {
      success: false,
      message: error.message
    };
  }
};

exports.getUserPlanDetailsByUserId = async (userId) => {
  let queryUserId = userId;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    const user = await User.findOne({ email: String(userId).trim().toLowerCase() });
    if (user) queryUserId = user._id;
  }

  const subscription = await UserSubscription.findOne({
    userId: queryUserId,
    status: "active",
  })
    .sort({ createdAt: -1 })
    .populate({
      path: "planId",
      select: "name displayName category duration durationDays price features",
    })
    .lean();

  if (!subscription) {
    return {
      success: false,
      message: "No active subscription found",
    };
  }

  const rawKey =
    subscription.planName ||
    (subscription.planId && (subscription.planId.displayName || subscription.planId.name)) ||
    subscription.planCategory ||
    "Personal";
  const canonicalKey = normalizePlanKey(rawKey);
  const master = MASTER_PLANS[canonicalKey] || MASTER_PLANS.personal;

  // If planId populated exists, return it; otherwise synthesize plan object from subscription details
  const planData = subscription.planId || {
    name: master.name,
    displayName: master.displayName,
    category: master.category,
    price: subscription.amountPaid || 500,
    duration: subscription.duration || "monthly",
    features: [
      "Dynamic QR Code",
      "Social Links Hub",
      "Location & Maps",
      "Instant Contact Share"
    ]
  };

  return {
    success: true,
    plan: planData,
    subscription: {
      startDate: subscription.startDate,
      endDate: subscription.endDate,
      status: subscription.status,
      amountPaid: subscription.amountPaid,
      purchasedAddons: subscription.purchasedAddons || [],
      unlockedFields: subscription.unlockedFields || [],
    }
  };
};

// Directly update or activate a user subscription plan (used when managing plan from dashboard/pricing)
exports.updateUserSubscriptionPlan = async ({ userId, email, planName, planCategory, billingCycle, price, selectedAddons }) => {
  try {
    let queryUserId = null;
    if (userId && mongoose.Types.ObjectId.isValid(userId)) {
      queryUserId = userId;
    } else if (email) {
      const user = await User.findOne({ email: email.trim().toLowerCase() });
      if (user) queryUserId = user._id;
    }

    if (!queryUserId) {
      return { success: false, message: "User not found for plan update" };
    }

    const activeTrial = await UserSubscription.findOne({
      userId: queryUserId,
      status: "active",
      paymentStatus: "free_trial",
      endDate: { $gt: new Date() }
    });
    if (activeTrial) {
      const scheduledPaidPlan = await UserSubscription.findOne({
        userId: queryUserId,
        activationScheduled: true,
        status: "pending",
        paymentStatus: "success",
        startDate: { $gt: new Date() },
        endDate: { $gt: new Date() }
      });
      if (scheduledPaidPlan) {
        return {
          success: false,
          message: "A paid plan is already scheduled to start after your free trial."
        };
      }

      return exports.updateTrialPlanSelection({
        userId: queryUserId,
        planName,
        billingCycle,
        selectedAddons
      });
    }

    const canonicalKey = normalizePlanKey(planName);
    const master = MASTER_PLANS[canonicalKey] || MASTER_PLANS.business;

    // Lookup plan in database if exists
    let plan = await Plan.findOne({
      $or: [
        { name: new RegExp(`^${master.name}$`, "i") },
        { displayName: new RegExp(`^${master.displayName}$`, "i") }
      ]
    });

    const durationCycle = billingCycle === "yearly" ? "yearly" : "monthly";
    const durationDays = durationCycle === "yearly" ? 365 : (plan?.durationDays || 30);
    const startDate = new Date();
    const endDate = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);

    const sanitizedAddons = Array.isArray(selectedAddons)
      ? selectedAddons.map(a => String(a).toLowerCase().trim())
      : [];

    const existingSub = await UserSubscription.findOne({ userId: queryUserId, status: "active" }).sort({ createdAt: -1 });

    let activeSubscription = null;

    if (existingSub) {
      existingSub.planId = plan ? plan._id : existingSub.planId;
      existingSub.planName = master.name;
      existingSub.planCategory = master.category;
      existingSub.duration = durationCycle;
      existingSub.startDate = startDate;
      existingSub.endDate = endDate;
      existingSub.status = "active";
      existingSub.paymentStatus = "success";
      existingSub.amountPaid = price ? Number(price) : (plan ? plan.price : (existingSub.amountPaid || 500));
      if (Array.isArray(selectedAddons)) existingSub.purchasedAddons = sanitizedAddons;
      await existingSub.save();
      activeSubscription = existingSub;
    } else {
      const newSub = await UserSubscription.create({
        userId: queryUserId,
        planId: plan ? plan._id : null,
        planName: master.name,
        planCategory: master.category,
        duration: durationCycle,
        startDate,
        endDate,
        paymentStatus: "success",
        status: "active",
        amountPaid: price ? Number(price) : (plan ? plan.price : 500),
        purchasedAddons: sanitizedAddons,
      });
      activeSubscription = newSub;
    }

    // Update existing user cards in DB to remove trial status and align with upgraded plan
    try {
      await syncUserCardsToPlan(queryUserId, master.name, email);
    } catch (cardUpdateErr) {
      console.warn("Notice: could not update cards on plan switch:", cardUpdateErr);
    }

    return {
      success: true,
      message: "Subscription plan updated successfully",
      subscription: activeSubscription,
      plan: plan || activeSubscription
    };
  } catch (error) {
    console.error("Error in updateUserSubscriptionPlan:", error);
    return {
      success: false,
      message: error.message
    };
  }
};

exports.updateTrialPlanSelection = async ({ userId, planName, billingCycle = "monthly", selectedAddons = [] }) => {
  try {
    if (!userId || !planName) {
      return { success: false, message: "User and plan are required" };
    }

    let trialSubscription = await UserSubscription.findOne({
      userId,
      paymentStatus: "free_trial",
      status: { $in: ["active", "expired"] }
    }).sort({ createdAt: -1 });
    if (!trialSubscription) {
      const previousSubscription = await UserSubscription.findOne({ userId });
      if (previousSubscription) {
        return {
          success: false,
          message: "No eligible free trial was found. Please choose a plan to purchase."
        };
      }

      const user = await User.findById(userId);
      if (!user) {
        return { success: false, message: "User not found." };
      }

      const canonicalKey = normalizePlanKey(planName);
      const master = MASTER_PLANS[canonicalKey] || MASTER_PLANS.personal;
      const durationCycle = billingCycle === "yearly" ? "yearly" : "monthly";
      const sanitizedAddons = Array.isArray(selectedAddons)
        ? [...new Set(selectedAddons.map(addon => String(addon).toLowerCase().trim()).filter(Boolean))]
        : [];
      const plan = await Plan.findOne({
        $or: [
          { name: new RegExp(`^${master.name}$`, "i") },
          { displayName: new RegExp(`^${master.displayName}$`, "i") }
        ],
        duration: durationCycle
      });

      const startDate = new Date();
      const endDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);
      const createdTrial = await UserSubscription.create({
        userId: user._id,
        planId: plan?._id || null,
        planName: master.name,
        planCategory: plan?.category || master.category,
        duration: durationCycle,
        startDate,
        endDate,
        paymentStatus: "free_trial",
        status: "active",
        amountPaid: 0,
        purchasedAddons: sanitizedAddons,
        unlockedFields: [],
        trialPlanLocked: true
      });

      return {
        success: true,
        trialExpired: false,
        trialPlanLocked: true,
        subscription: createdTrial,
        message: "Your selected plan and add-ons are saved for your free trial."
      };
    }

    if (
      !trialSubscription ||
      trialSubscription.paymentStatus !== "free_trial" ||
      !["active", "expired"].includes(trialSubscription.status)
    ) {
      return {
        success: false,
        message: "No eligible free trial was found. Please choose a plan to purchase."
      };
    }

    const now = new Date();
    const trialExpired = new Date(trialSubscription.endDate) <= now;
    const canonicalKey = normalizePlanKey(planName);
    const master = MASTER_PLANS[canonicalKey] || MASTER_PLANS.personal;
    const durationCycle = billingCycle === "yearly" ? "yearly" : "monthly";
    const sanitizedAddons = Array.isArray(selectedAddons)
      ? [...new Set(selectedAddons.map(addon => String(addon).toLowerCase().trim()).filter(Boolean))]
      : [];
    const scheduledPaidPlan = await UserSubscription.findOne({
      userId,
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success"
    }).sort({ createdAt: -1 });
    const existingPlanName = scheduledPaidPlan?.planName || trialSubscription.planName;
    const existingAddons = scheduledPaidPlan?.purchasedAddons || trialSubscription.purchasedAddons || [];
    const isPlanLocked = Boolean(scheduledPaidPlan || (trialSubscription.trialPlanLocked && !trialExpired));
    const requestedAddons = [...sanitizedAddons].sort();
    const lockedAddons = [...new Set(existingAddons.map(addon => String(addon).toLowerCase().trim()))].sort();

    if (isPlanLocked) {
      const requestedPlanMatches = normalizePlanKey(existingPlanName) === canonicalKey;
      const requestedAddonsMatch =
        JSON.stringify(requestedAddons) === JSON.stringify(lockedAddons);

      if (!requestedPlanMatches || !requestedAddonsMatch) {
        return {
          success: false,
          code: "TRIAL_PLAN_LOCKED",
          message: `Your trial plan is locked to ${existingPlanName}. You cannot change the plan or add-ons during this trial.`
        };
      }

      if (scheduledPaidPlan && !trialSubscription.trialPlanLocked) {
        trialSubscription.planId = scheduledPaidPlan.planId;
        trialSubscription.planName = scheduledPaidPlan.planName;
        trialSubscription.planCategory = scheduledPaidPlan.planCategory;
        trialSubscription.duration = scheduledPaidPlan.duration;
        trialSubscription.purchasedAddons = existingAddons;
        trialSubscription.unlockedFields = scheduledPaidPlan.unlockedFields || [];
        trialSubscription.trialPlanLocked = true;
        trialSubscription.trialPlanOrderId = scheduledPaidPlan.razorpayOrderId;
        await trialSubscription.save();
      }

      return {
        success: true,
        trialExpired,
        trialPlanLocked: true,
        subscription: trialSubscription,
        message: "Your trial plan is locked and cannot be changed."
      };
    }

    const plan = await Plan.findOne({
      $or: [
        { name: new RegExp(`^${master.name}$`, "i") },
        { displayName: new RegExp(`^${master.displayName}$`, "i") }
      ],
      duration: durationCycle
    });

    const trialUpdateFilter = {
      _id: trialSubscription._id,
      paymentStatus: "free_trial",
      status: trialExpired ? { $in: ["active", "expired"] } : "active",
      ...(trialExpired
        ? { endDate: { $lte: now } }
        : { endDate: { $gt: now }, trialPlanLocked: { $ne: true } })
    };
    const updatedTrial = await UserSubscription.findOneAndUpdate(
      trialUpdateFilter,
      {
        $set: {
          planId: plan ? plan._id : null,
          planName: master.name,
          planCategory: plan?.category || master.category,
          duration: durationCycle,
          purchasedAddons: sanitizedAddons,
          amountPaid: 0,
          paymentStatus: "free_trial",
          status: trialExpired ? "expired" : "active",
          trialPlanLocked: !trialExpired,
          trialPlanOrderId: null
        }
      },
      { new: true }
    );

    if (!updatedTrial) {
      const currentTrial = await UserSubscription.findById(trialSubscription._id);
      if (currentTrial?.trialPlanLocked && !trialExpired) {
        const samePlan = normalizePlanKey(currentTrial.planName) === canonicalKey;
        const currentAddons = [...new Set((currentTrial.purchasedAddons || [])
          .map(addon => String(addon).toLowerCase().trim()))].sort();
        if (samePlan && JSON.stringify(currentAddons) === JSON.stringify(requestedAddons)) {
          return {
            success: true,
            trialExpired: false,
            trialPlanLocked: true,
            subscription: currentTrial,
            message: "Your trial plan is locked and cannot be changed."
          };
        }
        return {
          success: false,
          code: "TRIAL_PLAN_LOCKED",
          message: `Your trial plan is locked to ${currentTrial.planName}. You cannot change the plan or add-ons during this trial.`
        };
      }

      return {
        success: false,
        message: "Your trial changed while saving this selection. Refresh the page and try again."
      };
    }

    return {
      success: true,
      trialExpired,
      trialPlanLocked: updatedTrial.trialPlanLocked,
      subscription: updatedTrial,
      message: trialExpired
        ? "Your free trial has expired. Complete checkout to activate your plan."
        : "Your plan and add-ons are saved for your free trial."
    };
  } catch (error) {
    console.error("Error saving free-trial plan selection:", error);
    return { success: false, message: error.message || "Could not save your plan selection" };
  }
};

// Check if user's subscription or 7-day free trial is currently active
exports.checkUserSubscriptionActive = async (userIdOrEmail) => {
  try {
    if (!userIdOrEmail) {
      return { active: false, reason: "no_user", message: "User identifier not provided" };
    }

    let queryUserId = userIdOrEmail;
    if (!mongoose.Types.ObjectId.isValid(userIdOrEmail)) {
      const user = await User.findOne({ email: String(userIdOrEmail).trim().toLowerCase() });
      if (user) {
        queryUserId = user._id;
      } else {
        return { active: false, reason: "user_not_found", message: "User not found" };
      }
    }

    const statusObj = await exports.getUserSubscriptionStatus(queryUserId);
    if (!statusObj.hasSubscription) {
      return { active: false, reason: "no_subscription", message: "No subscription record found" };
    }

    if (statusObj.status === "expired" || statusObj.daysLeft <= 0) {
      if (statusObj.activationScheduled) {
        return {
          active: false,
          reason: "pending",
          message: "Your paid plan is scheduled to start after your free trial.",
          subscription: statusObj
        };
      }
      return {
        active: false,
        reason: "expired",
        message: "Your 7-day free trial or subscription has expired. Please purchase a plan to continue.",
        subscription: statusObj
      };
    }

    return {
      active: true,
      subscription: statusObj
    };
  } catch (err) {
    console.error("Error checking active subscription:", err);
    return { active: false, reason: "error", message: err.message };
  }
};
