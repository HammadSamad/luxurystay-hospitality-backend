import express from "express";
import { authenticate, authorizeModule } from "../Middleware/auth.mjs";
import { uploadProfileImage } from "../Middleware/upload.mjs";
import { changePassword, changeUserRole, createStaffAccount, getCurrentUser, listUsers, setUserStatus, updateProfile } from "../Controller/UserController.mjs";

const userRoute = express.Router();
userRoute.get("/me", authenticate, getCurrentUser);
userRoute.put("/change-password", authenticate, changePassword);
userRoute.put("/profile", authenticate, uploadProfileImage, updateProfile);
userRoute.get("/", authenticate, authorizeModule("staff"), listUsers);
userRoute.post("/staff-account", authenticate, authorizeModule("staff"), createStaffAccount);
userRoute.put("/:id/status", authenticate, authorizeModule("staff"), setUserStatus);
userRoute.put("/:id/role", authenticate, authorizeModule("roles"), changeUserRole);
export default userRoute;
