const express = require("express");
const router = express.Router();
const { visibleProfile } = require("../middleware/profilePrivacy");
const { authenticate, optionalAuth } = require("../middleware/authMiddleware");
const userProfileController = require("../controllers/userProfileController");

// Public routes (no auth needed for viewing profiles)
router.get("/:id/profile", optionalAuth, visibleProfile, userProfileController.getPublicProfile);
router.get("/:id/posts", optionalAuth, visibleProfile, userProfileController.getUserPosts);

// Private routes
router.put("/me/bio", authenticate, userProfileController.updateBio);

module.exports = router;
