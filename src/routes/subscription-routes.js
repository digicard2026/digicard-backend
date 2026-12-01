const express = require("express");
const router = express.Router();

const {
  getSubscriptionStatus,
  getSubscriptionDetails,
  getSubscriptionHistory,
  checkSubscriptionEligibility,
  getUserPlanDetails,
  updateUserPlan,
  saveTrialPlanSelection
} = require("../controllers/subscription-controller");

const auth = require("../middlewares/auth-middleware");

// Your existing route
router.get("/status", auth, getSubscriptionStatus);

// New routes
router.get("/details", auth, getSubscriptionDetails);
router.get("/history", auth, getSubscriptionHistory);
router.get("/check-eligibility", auth, checkSubscriptionEligibility);
router.get("/user-plan/:userId", getUserPlanDetails);
router.post("/update-user-plan", updateUserPlan);
router.post("/save-trial-plan", auth, saveTrialPlanSelection);

module.exports = router;

