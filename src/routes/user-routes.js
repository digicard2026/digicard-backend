const express = require("express");
const router = express.Router();
const userController = require("../controllers/user-controller");
const auth = require("../middlewares/auth-middleware");


// -------------------- AUTH & USER --------------------
router.post("/sign-up", userController.signUp);  
router.post("/auto-create-for-card", userController.autoCreateUserForCard);
router.post("/verify-user", userController.verifyUser);         
router.patch("/onboarding/identity-selected", auth, userController.markIdentitySelected);
router.patch("/onboarding/invoice", auth, userController.saveOnboardingInvoice);
router.patch("/onboarding/completed", auth, userController.markOnboardingCompleted);
router.get("/profile/:id", userController.getUserById);
router.get("/:id", userController.getUserById);             

// -------------------- EMAIL VERIFICATION --------------------
router.get("/verify-email/:token", userController.verifyEmail);              
router.post("/resend-verification-email", userController.resendVerificationEmail);

// -------------------- PASSWORD RESET FLOW --------------------
router.post("/send-reset-link", userController.forgotPassword);           
router.get("/reset-password/:resetToken", userController.verifyResetToken);
router.post("/save-new-password", userController.resetPassword);          

// -------------------- OTHER --------------------
router.post("/logout", userController.logout);                          
router.patch("/:id", userController.updateUserRoleAndComplete);           

module.exports = router;

