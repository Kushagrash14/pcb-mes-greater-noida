import { getProductionOrderRoute, updateProductionOrderRoute } from "../controller/productionOrderRoute.controller.js";
import e from "express";
import {
  createProductionOrder,
  updateProductionOrder,
  getReusableQr,
  getProductionOrderItems,
  startProductionOrder,
  pauseProductionOrder,
  resumeProductionOrder,
  getProductionOrders,
  getProductionOrderById,
  cancelProductionOrder,
  deleteProductionOrder,
  getMyLineProductionOrders,
} from "../controller/productionOrderController.js";
import { requireRoles, verifyToken } from "../middleWare/auth.middleware.js";
const router = e.Router();

const orderManagers = [verifyToken, requireRoles("SYSTEM_ADMIN", "ADMIN")];

router.post("/create", ...orderManagers, createProductionOrder);

router.get("/all", ...orderManagers, getProductionOrders);
router.get("/my-line", verifyToken, getMyLineProductionOrders);
router.get("/reusable-qr", ...orderManagers, getReusableQr);   // before "/:id"
router.get("/:id/route", ...orderManagers, getProductionOrderRoute);
router.put("/:id/route", ...orderManagers, updateProductionOrderRoute);
router.get("/:id", ...orderManagers, getProductionOrderById);
router.put("/:id/update", ...orderManagers, updateProductionOrder);
router.patch("/:id/cancel", ...orderManagers, cancelProductionOrder);
router.patch("/:id/start", ...orderManagers, startProductionOrder);
router.patch("/:id/pause", ...orderManagers, pauseProductionOrder);
router.patch("/:id/resume", ...orderManagers, resumeProductionOrder);
router.delete("/:id", ...orderManagers, deleteProductionOrder);
router.get("/:id/items", ...orderManagers, getProductionOrderItems);



export default router;
