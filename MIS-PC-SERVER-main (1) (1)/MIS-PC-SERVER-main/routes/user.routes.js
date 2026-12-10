import e from "express";
import {createUser, loginUser, logout, getMe, getUsers, updateUser, changePassword, deleteUser } from "../controller/user.controller.js";
import { requireRoles, verifyToken } from "../middleWare/auth.middleware.js";

const router = e.Router();

router.post("/login", loginUser);
router.get("/me", verifyToken, getMe);
router.post("/logout", verifyToken, logout);


router.post("/create", verifyToken, requireRoles("SYSTEM_ADMIN", "ADMIN"), createUser);
router.get("/all", verifyToken, requireRoles("SYSTEM_ADMIN", "ADMIN"), getUsers);
router.put("/update/:id", verifyToken, requireRoles("SYSTEM_ADMIN", "ADMIN"), updateUser);
router.put("/change-password/:id", verifyToken, changePassword);
router.delete("/delete/:id", verifyToken, requireRoles("SYSTEM_ADMIN", "ADMIN"), deleteUser);

export default router;
