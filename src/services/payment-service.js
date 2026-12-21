const razorpay = require("../utils/razorpay");
const crypto = require("crypto");
const Plan = require("../models/plan.model");
const Addon = require("../models/addon.model");
const SubscriptionPlan = require("../models/subscriptionPlan.model");
const UserSubscription = require("../models/user-subscription.model");
const {
  getUserSubscriptionStatus,
  syncUserCardsToPlan
} = require("./subscription-service");

const mongoose = require("mongoose");

// Helper function to calculate dates
const calculateDates = (durationDays, startsAt = new Date()) => {
  const startDate = new Date(startsAt);
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + durationDays);
  return { startDate, endDate };
};

// Your existing function - unchanged
exports.createOrderService = async (amount, planDetails = {}) => {
  try {
    const options = {
      amount: amount * 100,
      currency: "INR",
      receipt: `receipt_${Date.now()}`,
      notes: planDetails
    };

    const order = await razorpay.orders.create(options);

    return {
      success: true,
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        receipt: order.receipt,
        status: order.status
      }
    };
  } catch (error) {
    console.error("Error creating order:", error);
    return {
      success: false,
      message: error.message || "Failed to create order"
    };
  }
};

const { defaultAddons } = require("../controllers/addon-controller");

const STATIC_ADDON_CATALOG = {
  gallery: { key: 'gallery', name: 'Photo Gallery', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: ['gallery'] },
  docsbuilder: { key: 'docsbuilder', name: 'Docs Builder', price: 150, yearlyPrice: 1350, billingType: 'monthly', unlockedFields: ['catalogPDF', 'downloads'] },
  profilebuilder: { key: 'profilebuilder', name: 'Profile / Portfolio Builder', price: 150, yearlyPrice: 1350, billingType: 'monthly', unlockedFields: ['brandLabel', 'foundedName'] },
  portfoliobuilder: { key: 'portfoliobuilder', name: 'Portfolio Builder', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: ['servicesProducts', 'productRangeDisplay'] },
  catalogbuilder: { key: 'catalogbuilder', name: 'Catalog Builder', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: ['catalog', 'catalogPDF'] },
  brochurebuilder: { key: 'brochurebuilder', name: 'Brochure Builder', price: 150, yearlyPrice: 1350, billingType: 'monthly', unlockedFields: ['catalogPDF'] },
  nfccard: { key: 'nfccard', name: 'NFC Smart Card', price: 499, yearlyPrice: 499, billingType: 'one-time', isOneTime: true, unlockedFields: ['nfcSettings'] },
  leadgen: { key: 'leadgen', name: 'Lead Generation', price: 250, yearlyPrice: 2250, billingType: 'monthly', unlockedFields: ['interactiveElements'] },
  leadmanagement: { key: 'leadmanagement', name: 'Lead Management', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: ['clientList'] },
  appointmentbooking: { key: 'appointmentbooking', name: 'Appointment Booking', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: ['businessHours'] },
  whatsappintegration: { key: 'whatsappintegration', name: 'WhatsApp Integration', price: 150, yearlyPrice: 1350, billingType: 'monthly', unlockedFields: ['enableWhatsApp'] },
  analytics: { key: 'analytics', name: 'Advanced Analytics', price: 150, yearlyPrice: 1350, billingType: 'monthly', unlockedFields: ['analytics'] },
  docsmanager: { key: 'docsmanager', name: 'Docs Manager', price: 150, yearlyPrice: 1350, billingType: 'monthly', unlockedFields: ['downloads'] },
  nfccardservice: { key: 'nfccardservice', name: 'NFC Card Service', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: [] },
  multiwebsitesetup: { key: 'multiwebsitesetup', name: 'Custom Multi-Website Setup', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: [] },
  customcardsetup: { key: 'customcardsetup', name: 'Custom Card Setup', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: [] },
  profilereaction: { key: 'profilereaction', name: 'Custom Profile Reaction', price: 200, yearlyPrice: 1800, billingType: 'monthly', unlockedFields: [] }
};

const MASTER_PLANS_MAP = {
  personal: { name: 'Personal', displayName: 'DI - Individuals', monthlyPrice: 500, yearlyPrice: 3500, category: 'personal', categoryGroup: 'individual' },
  business: { name: 'Business', displayName: 'DI - Working Professional', monthlyPrice: 800, yearlyPrice: 6800, category: 'business', categoryGroup: 'individual' },
  businesspremium: { name: 'BusinessPremium', displayName: 'DI - Service Providers', monthlyPrice: 1200, yearlyPrice: 8200, category: 'business premium', categoryGroup: 'individual' },
  professionals: { name: 'Professionals', displayName: 'DI - Professionals', monthlyPrice: 1500, yearlyPrice: 12000, category: 'professionals', categoryGroup: 'individual' },
  professionalpro: { name: 'ProfessionalPro', displayName: 'DI - Professional Pro', monthlyPrice: 1800, yearlyPrice: 14400, category: 'professionalpro', categoryGroup: 'individual' },
  entrepreneurials: { name: 'Entrepreneurials', displayName: 'DI - Entrepreneurials', monthlyPrice: 1800, yearlyPrice: 15000, category: 'entrepreneurials', categoryGroup: 'business' },
  entrepreneurialsmulti: { name: 'EntrepreneurialsMulti', displayName: 'DI - Multi-Activities', monthlyPrice: 2200, yearlyPrice: 18000, category: 'entrepreneurialsmulti', categoryGroup: 'business' },
  corporatebusiness: { name: 'CorporateBusiness', displayName: 'DI - Business', monthlyPrice: 2500, yearlyPrice: 22000, category: 'corporatebusiness', categoryGroup: 'business' },
  team: { name: 'Team', displayName: 'DI - Team', monthlyPrice: 2800, yearlyPrice: 24000, category: 'team', categoryGroup: 'business' },
  miniwebsite: { name: 'MiniWebsite', displayName: 'DP - Mini Website', monthlyPrice: 3000, yearlyPrice: 27000, category: 'miniwebsite', categoryGroup: 'business' }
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

// NEW: Create order with subscription and optional addons
exports.createOrderWithSubscription = async (
  planId,
  userId,
  selectedAddons = [],
  billingCycle = "monthly",
  planName = null
) => {
  try {
    const isYearly = (billingCycle === "yearly");

    const alreadyScheduled = await UserSubscription.findOne({
      userId,
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success"
    });
    if (alreadyScheduled) {
      return {
        success: false,
        message: "A paid plan is already scheduled to start after your free trial."
      };
    }

    // Clean plan name if a prefixed ID like 'plan_Business_yearly_1' was passed
    let cleanPlanName = planName;
    if (!cleanPlanName && typeof planId === "string") {
      if (planId.startsWith("plan_")) {
        const parts = planId.replace(/^plan_/, "").split("_");
        cleanPlanName = parts[0];
      } else if (!mongoose.Types.ObjectId.isValid(planId)) {
        cleanPlanName = planId;
      }
    }

    const canonicalKey = normalizePlanKey(cleanPlanName || planName || planId);
    const masterMeta = MASTER_PLANS_MAP[canonicalKey] || MASTER_PLANS_MAP.business;
    const normalizedAddonKeys = Array.isArray(selectedAddons)
      ? [...new Set(selectedAddons.map(a => String(a).toLowerCase().trim()).filter(Boolean))]
      : [];
    const activeTrial = await UserSubscription.findOne({
      userId,
      status: "active",
      paymentStatus: "free_trial",
      endDate: { $gt: new Date() }
    }).sort({ createdAt: -1 });

    if (activeTrial?.trialPlanLocked) {
      const lockedAddons = [...new Set((activeTrial.purchasedAddons || [])
        .map(addon => String(addon).toLowerCase().trim()))].sort();
      const requestedAddons = [...normalizedAddonKeys].sort();
      if (
        normalizePlanKey(activeTrial.planName) !== canonicalKey ||
        JSON.stringify(lockedAddons) !== JSON.stringify(requestedAddons)
      ) {
        return {
          success: false,
          message: "Your trial plan and add-ons are locked. You cannot purchase a different selection during this trial."
        };
      }
    }

    // Get plan details (support ObjectId or name)
    let plan = null;
    if (mongoose.Types.ObjectId.isValid(planId)) {
      plan = await Plan.findById(planId);
    }
    if (!plan && masterMeta) {
      plan = await Plan.findOne({
        $or: [
          { name: new RegExp(`^${masterMeta.name}$`, "i") },
          { displayName: new RegExp(`^${masterMeta.displayName}$`, "i") }
        ],
        duration: isYearly ? "yearly" : "monthly"
      });
      if (!plan) {
        plan = await Plan.findOne({
          $or: [
            { name: new RegExp(`^${masterMeta.name}$`, "i") },
            { displayName: new RegExp(`^${masterMeta.displayName}$`, "i") }
          ]
        });
      }
    }

    // Fallback: If still not in DB, synthesize using master catalog and any DB plan ID for ref
    let effectivePlanId = plan?._id;
    if (!effectivePlanId) {
      const anyDbPlan = await Plan.findOne();
      effectivePlanId = anyDbPlan?._id || new mongoose.Types.ObjectId();
    }

    if (!plan) {
      plan = {
        _id: effectivePlanId,
        name: masterMeta.name,
        displayName: masterMeta.displayName,
        category: masterMeta.category,
        categoryGroup: masterMeta.categoryGroup,
        duration: isYearly ? "yearly" : "monthly",
        durationDays: isYearly ? 365 : 30,
        price: isYearly ? masterMeta.yearlyPrice : masterMeta.monthlyPrice,
        monthlyPrice: masterMeta.monthlyPrice,
        yearlyPrice: masterMeta.yearlyPrice,
        allowedFields: []
      };
    }

    // Calculate add-on prices and collect unlocked fields
    let addonTotal = 0;
    const unlockedFieldsSet = new Set(plan.allowedFields || []);

    // Try finding in DB, with fallback to static catalog
    let addonDocs = [];
    try {
      if (normalizedAddonKeys.length > 0) {
        addonDocs = await Addon.find({ key: { $in: normalizedAddonKeys }, isActive: true });
        // Background auto-seed if Addon collection has 0 items
        if (addonDocs.length === 0 && defaultAddons && defaultAddons.length > 0) {
          Addon.insertMany(defaultAddons).catch(() => { });
        }
      }
    } catch (e) {
      console.warn("Notice: Addon collection lookup, using static catalog:", e.message);
    }

    const addonDocMap = {};
    (addonDocs || []).forEach(d => {
      if (d.key) addonDocMap[d.key.toLowerCase()] = d;
    });

    for (const key of normalizedAddonKeys) {
      const dbDoc = addonDocMap[key];
      const staticMeta = STATIC_ADDON_CATALOG[key];

      let price = 0;
      let unlocked = [];

      if (dbDoc) {
        const isOneTime = dbDoc.billingType === "one-time";
        if (isYearly) {
          price = isOneTime ? dbDoc.price : ((staticMeta?.yearlyPrice) || (dbDoc.price * 9));
        } else {
          price = dbDoc.price;
        }
        unlocked = dbDoc.unlockedFields || [];
      } else if (staticMeta) {
        price = isYearly ? staticMeta.yearlyPrice : staticMeta.price;
        unlocked = staticMeta.unlockedFields || [];
      } else {
        throw new Error(`Unsupported add-on: ${key}`);
      }

      addonTotal += price;
      unlocked.forEach(f => unlockedFieldsSet.add(f));
    }

    const basePlanPrice = isYearly
      ? (plan.yearlyPrice || (plan.duration === "yearly" ? plan.price : masterMeta.yearlyPrice))
      : (plan.monthlyPrice || (plan.duration === "monthly" ? plan.price : masterMeta.monthlyPrice));

    const computedFinalPrice = basePlanPrice + addonTotal;
    const finalPrice = computedFinalPrice;

    // Create Razorpay order for the FULL AMOUNT (base plan + add-ons) in paise
    const order = await razorpay.orders.create({
      amount: Math.round(finalPrice * 100),
      currency: "INR",
      receipt: `receipt_${Date.now()}_${userId.toString().substring(0, 8)}`,
      notes: {
        planId: plan._id.toString(),
        planName: plan.name,
        userId: userId.toString(),
        category: plan.category || "individual",
        duration: isYearly ? "yearly" : "monthly",
        addons: normalizedAddonKeys.join(","),
        basePrice: String(basePlanPrice),
        addonTotal: String(addonTotal),
        finalPrice: String(finalPrice)
      }
    });

    // Create SubscriptionPlan record
    const selectedDurationDays = isYearly
      ? (plan.durationDays > 30 ? plan.durationDays : 365)
      : (plan.durationDays || 30);
    const subscriptionPlan = new SubscriptionPlan({
      userId: userId,
      planId: plan._id,
      planName: plan.name,
      duration: isYearly ? "yearly" : "monthly",
      selectedPrice: finalPrice,
      selectedDurationDays,
      status: "pending",
      razorpayOrderId: order.id,
      paymentStatus: "pending",
      purchasedAddons: normalizedAddonKeys,
      unlockedFields: Array.from(unlockedFieldsSet)
    });

    await subscriptionPlan.save();

    return {
      success: true,
      order: {
        id: order.id,
        amount: order.amount,
        currency: order.currency,
        receipt: order.receipt,
        status: order.status
      },
      plan: {
        id: plan._id,
        name: plan.name,
        category: plan.category,
        duration: isYearly ? "yearly" : "monthly",
        durationDays: plan.durationDays,
        basePrice: basePlanPrice,
        addonTotal: addonTotal,
        totalPrice: finalPrice
      },
      subscriptionPlanId: subscriptionPlan._id.toString(),
      message: "Order created successfully"
    };
  } catch (error) {
    console.error("Error creating order with subscription:", error);
    return {
      success: false,
      message: error.message || "Failed to create order"
    };
  }
};

// Your existing function - unchanged
exports.verifyPaymentService = (
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature
) => {
  try {
    const body = `${razorpay_order_id}|${razorpay_payment_id}`;

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest("hex");

    const isValid = expectedSignature === razorpay_signature;

    return {
      success: isValid,
      isValid: isValid,
      message: isValid ? "Payment verified successfully" : "Invalid payment signature"
    };
  } catch (error) {
    console.error("Error verifying payment:", error);
    return {
      success: false,
      isValid: false,
      message: error.message || "Payment verification failed"
    };
  }
};

// NEW: Verify payment and activate subscription
exports.verifyAndActivateSubscription = async (
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
  userId,
  planId,
  planName = null,
  duration = null
) => {
  try {
    // Verify payment signature
    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest("hex");

    const isValid = expectedSignature === razorpay_signature;

    if (!isValid) {
      return {
        success: false,
        isValid: false,
        message: "Invalid payment signature"
      };
    }

    const alreadyActivated = await UserSubscription.findOne({
      razorpayOrderId: razorpay_order_id,
      userId
    });
    if (alreadyActivated) {
      if (alreadyActivated.paymentId !== razorpay_payment_id) {
        return {
          success: false,
          isValid: false,
          message: "This order is already associated with another payment."
        };
      }

      const completedOrder = await SubscriptionPlan.findOne({
        razorpayOrderId: razorpay_order_id,
        userId
      });
      if (completedOrder && completedOrder.status === "pending") {
        completedOrder.status = "completed";
        completedOrder.paymentStatus = "success";
        completedOrder.transactionId = razorpay_payment_id;
        await completedOrder.save();
      }

      if (alreadyActivated.status === "active") {
        try {
          await syncUserCardsToPlan(userId, alreadyActivated.planName);
        } catch (cardErr) {
          console.warn("Could not update card trial status upon payment retry:", cardErr);
        }
      }

      const scheduled = Boolean(alreadyActivated.activationScheduled && alreadyActivated.status === "pending");
      return {
        success: true,
        isValid: true,
        activationScheduled: scheduled,
        message: scheduled
          ? "Payment verified. Your paid plan will start after your 7-day free trial."
          : "Payment verified and subscription activated successfully",
        subscription: alreadyActivated,
        planDetails: {
          duration: alreadyActivated.duration,
          startDate: alreadyActivated.startDate,
          endDate: alreadyActivated.endDate
        }
      };
    }

    const subscriptionPlan = await SubscriptionPlan.findOne({
      razorpayOrderId: razorpay_order_id,
      userId,
      status: "pending",
      paymentStatus: "pending"
    });

    if (!subscriptionPlan) {
      return {
        success: false,
        isValid: false,
        message: "No pending subscription order was found for this account"
      };
    }

    const savedPlan = await Plan.findById(subscriptionPlan.planId);
    const savedPlanName = subscriptionPlan.planName || savedPlan?.name || planName;
    const savedDuration = subscriptionPlan.duration || duration || savedPlan?.duration || "monthly";

    // Clean plan name if string like 'plan_Business_yearly_1' was passed
    let cleanPlanName = savedPlanName;
    if (!cleanPlanName && typeof planId === "string") {
      if (planId.startsWith("plan_")) {
        cleanPlanName = planId.replace(/^plan_/, "").split("_")[0];
      } else if (!mongoose.Types.ObjectId.isValid(planId)) {
        cleanPlanName = planId;
      }
    }

    const canonicalKey = normalizePlanKey(cleanPlanName || planName || planId);
    const masterMeta = MASTER_PLANS_MAP[canonicalKey] || MASTER_PLANS_MAP.business;

    // Get plan details safely (support ObjectId or plan name)
    let plan = savedPlan;
    if (!plan && masterMeta) {
      plan = await Plan.findOne({
        $or: [
          { name: new RegExp(`^${masterMeta.name}$`, "i") },
          { displayName: new RegExp(`^${masterMeta.displayName}$`, "i") }
        ],
        duration: savedDuration
      });
    }
    if (!plan) {
      plan = {
        _id: subscriptionPlan.planId,
        name: masterMeta.name,
        displayName: masterMeta.displayName,
        category: masterMeta.category,
        categoryGroup: masterMeta.categoryGroup,
        duration: savedDuration,
        durationDays: subscriptionPlan.selectedDurationDays || (savedDuration === "yearly" ? 365 : 30),
        price: subscriptionPlan.selectedPrice
      };
    }

    // Calculate dates
    const durationDays = subscriptionPlan.selectedDurationDays || plan.durationDays || (savedDuration === "yearly" ? 365 : 30);
    const now = new Date();
    await getUserSubscriptionStatus(userId);
    const existingScheduledPlan = await UserSubscription.findOne({
      userId,
      activationScheduled: true,
      status: "pending",
      paymentStatus: "success"
    });
    if (existingScheduledPlan) {
      return {
        success: false,
        isValid: false,
        message: "A paid plan has already been scheduled for this trial. If this payment was charged, contact support."
      };
    }

    let activeTrial = await UserSubscription.findOne({
      userId,
      status: "active",
      paymentStatus: "free_trial",
      endDate: { $gt: now }
    }).sort({ createdAt: -1 });

    if (!activeTrial && !(await UserSubscription.exists({ userId }))) {
      const trialEndDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      activeTrial = await UserSubscription.create({
        userId,
        planId: plan._id || null,
        planName: masterMeta.name || plan.name,
        planCategory: masterMeta.category || plan.categoryGroup || plan.category,
        duration: savedDuration,
        startDate: now,
        endDate: trialEndDate,
        paymentStatus: "free_trial",
        status: "active",
        amountPaid: 0,
        purchasedAddons: subscriptionPlan.purchasedAddons || [],
        unlockedFields: subscriptionPlan.unlockedFields || [],
        trialPlanLocked: false
      });
    }

    if (activeTrial) {
      const requestedAddons = [...new Set((subscriptionPlan.purchasedAddons || [])
        .map(addon => String(addon).toLowerCase().trim()))].sort();
      const lockedAddons = [...new Set((activeTrial.purchasedAddons || [])
        .map(addon => String(addon).toLowerCase().trim()))].sort();
      const expectedPlanName = masterMeta.name || plan.name;
      const selectedAddonKeys = subscriptionPlan.purchasedAddons || [];

      if (
        activeTrial.trialPlanLocked &&
        (
          normalizePlanKey(activeTrial.planName) !== canonicalKey ||
          JSON.stringify(lockedAddons) !== JSON.stringify(requestedAddons)
        )
      ) {
        return {
          success: false,
          isValid: false,
          message: "This payment does not match the plan locked to your trial. If you were charged, contact support."
        };
      }

      const claimedTrial = await UserSubscription.findOneAndUpdate(
        {
          _id: activeTrial._id,
          $or: [
            { trialPlanLocked: { $ne: true } },
            {
              $and: [
                { trialPlanOrderId: null },
                { planName: expectedPlanName },
                { purchasedAddons: { $all: selectedAddonKeys } },
                { purchasedAddons: { $size: selectedAddonKeys.length } }
              ]
            },
            { trialPlanOrderId: razorpay_order_id }
          ]
        },
        {
          $set: {
            planId: plan._id,
            planName: expectedPlanName,
            planCategory: masterMeta.category || plan.categoryGroup || plan.category,
            duration: savedDuration,
            purchasedAddons: selectedAddonKeys,
            unlockedFields: subscriptionPlan.unlockedFields || [],
            trialPlanLocked: true,
            trialPlanOrderId: razorpay_order_id
          }
        },
        { new: true }
      );

      if (!claimedTrial) {
        return {
          success: false,
          isValid: false,
          message: "Another plan selection is already locked for this trial. If you were charged, contact support."
        };
      }
    }

    const startDate = activeTrial ? new Date(activeTrial.endDate) : now;
    const activationScheduled = startDate > now;
    const { startDate: subscriptionStartDate, endDate } = calculateDates(durationDays, startDate);

    if (!activationScheduled) {
      await UserSubscription.updateMany(
        {
          userId: userId,
          status: "active"
        },
        {
          status: "expired",
          endDate: now
        }
      );
    }

    // Create new UserSubscription
    const userSubscription = new UserSubscription({
      userId: userId,
      planId: plan._id,
      subscriptionPlanId: subscriptionPlan._id,
      planName: masterMeta.name || plan.name,
      planCategory: masterMeta.category || plan.categoryGroup || plan.category,
      duration: savedDuration,
      startDate: subscriptionStartDate,
      endDate: endDate,
      paymentId: razorpay_payment_id,
      amountPaid: subscriptionPlan.selectedPrice,
      status: activationScheduled ? "pending" : "active",
      activationScheduled,
      paymentStatus: "success",
      razorpayOrderId: razorpay_order_id,
      razorpaySignature: razorpay_signature,
      purchasedAddons: subscriptionPlan.purchasedAddons,
      unlockedFields: subscriptionPlan.unlockedFields || []
    });

    await userSubscription.save();

    subscriptionPlan.status = "completed";
    subscriptionPlan.paymentStatus = "success";
    subscriptionPlan.transactionId = razorpay_payment_id;
    await subscriptionPlan.save();

    if (!activationScheduled) {
      try {
        await syncUserCardsToPlan(userId, masterMeta.name || plan.name);
      } catch (cardErr) {
        console.warn("Could not update card trial status upon payment:", cardErr);
      }
    }

    return {
      success: true,
      isValid: true,
      activationScheduled,
      message: activationScheduled
        ? "Payment verified. Your paid plan will start after your 7-day free trial."
        : "Payment verified and subscription activated successfully",
      subscription: userSubscription,
      planDetails: {
        category: plan.category,
        duration: plan.duration,
        price: plan.price,
        startDate: subscriptionStartDate,
        endDate: endDate,
        durationDays: plan.durationDays
      }
    };
  } catch (error) {
    console.error("Error verifying and activating subscription:", error);
    return {
      success: false,
      isValid: false,
      message: error.message || "Failed to verify payment"
    };
  }
};

// NEW: Cancel subscription
exports.cancelSubscription = async (userId) => {
  try {
    const subscription = await UserSubscription.findOne({
      userId: userId,
      status: "active"
    });

    if (!subscription) {
      return {
        success: false,
        message: "No active subscription found"
      };
    }

    subscription.status = "cancelled";
    subscription.endDate = new Date();
    await subscription.save();

    // Also update SubscriptionPlan
    await SubscriptionPlan.findByIdAndUpdate(
      subscription.subscriptionPlanId,
      {
        status: "cancelled"
      }
    );

    return {
      success: true,
      message: "Subscription cancelled successfully",
      subscription: subscription
    };
  } catch (error) {
    console.error("Error cancelling subscription:", error);
    return {
      success: false,
      message: error.message || "Failed to cancel subscription"
    };
  }
};