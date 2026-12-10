import express from "express";
import {
  getAllExternalSources,
  getExternalSourceById,
  createExternalSource,
  updateExternalSource,
  deleteExternalSource,
  getMachineByCode,
} from "../controller/externalSource.controller.js";
import { requireRoles, verifyToken } from "../middleWare/auth.middleware.js";

const router = express.Router();

const administrators = [verifyToken, requireRoles("SYSTEM_ADMIN", "ADMIN")];

router.get("/all", ...administrators, getAllExternalSources);
router.get("/update/:id", ...administrators, getExternalSourceById);
router.post("/create", ...administrators, createExternalSource);
router.put("/update/:id", ...administrators, updateExternalSource);
router.delete("/delete/:id", ...administrators, deleteExternalSource);
// Machine connectors resolve their configured code here; this read-only
// lookup remains available to the connector, while browser CORS is allowlisted.
router.get("/machine/:machineCode", getMachineByCode);

// full route is /external-source/machine/:machineCode, e.g. /external-source/machine/ICT-0001

export default router;
