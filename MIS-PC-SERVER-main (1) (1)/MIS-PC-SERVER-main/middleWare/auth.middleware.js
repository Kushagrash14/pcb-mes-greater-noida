import jwt from "jsonwebtoken";
import pool from "../DB/config/mysql.config.js";

export function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Not authenticated",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      message:
        "Session expired, please login again",
    });
  }
}

export const createRequireRoles = (findUser) => (...allowedRoles) => async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: "Not authenticated" });
  }

  try {
    // Check the current database role so a demoted/deactivated account cannot
    // keep using a stale privileged JWT until it expires.
    const currentUser = await findUser(req.user.id);

    if (!currentUser || Number(currentUser.is_active) !== 1) {
      return res.status(401).json({
        success: false,
        message: "User account is inactive or no longer exists",
      });
    }

    req.user.role = currentUser.role;

    if (!allowedRoles.includes(currentUser.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action",
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

export const requireRoles = createRequireRoles(async (userId) => {
  const [users] = await pool.query(
    "SELECT role, is_active FROM users WHERE id = ? LIMIT 1",
    [userId]
  );
  return users[0] || null;
});
