import pool from "../DB/config/mysql.config.js";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

async function assertOperatorStageMatchesLine(lineId, stageId, factoryId) {
  if (!lineId || !stageId) {
    return {
      ok: false,
      message: "Operators require both a production line and a station/stage.",
    };
  }

  const [rows] = await pool.query(
    `
    SELECT s.id, s.name, s.line_id, l.factory_id
    FROM stages s
    INNER JOIN production_lines l ON l.id = s.line_id
    WHERE s.id = ?
      AND s.is_active = 1
      AND l.is_active = 1
      AND l.factory_id = ?
    LIMIT 1
    `,
    [stageId, factoryId]
  );

  if (!rows.length) {
    return { ok: false, message: "Selected stage was not found or is inactive." };
  }

  if (Number(rows[0].line_id) !== Number(lineId)) {
    return {
      ok: false,
      message: `Stage "${rows[0].name}" does not belong to the selected production line.`,
    };
  }

  return { ok: true, stage: rows[0] };
}

// createUser

export const createUser = async (req, res) => {
  try {
    const {
      username,
      password,
      name,
      email,
      role,
      factory_id,
      line_id,
      line_name,
      stage_id,
    } = req.body;

    if (!username || !password || !name || !role) {
      return res.status(400).json({
        success: false,
        message: "Username, password, name and role are required",
      });
    }

    if (!["SYSTEM_ADMIN", "ADMIN", "OPERATOR"].includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid user role" });
    }

    const [creatorRows] = await pool.query(
      "SELECT factory_id FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!creatorRows.length) {
      return res.status(401).json({ success: false, message: "User session is no longer valid" });
    }

    let assignedFactoryId = factory_id || null;
    if (req.user.role === "ADMIN") {
      if (role !== "OPERATOR") {
        return res.status(403).json({ success: false, message: "Admins can create operator accounts only" });
      }
      assignedFactoryId = creatorRows[0].factory_id;
    }

    if (role === "OPERATOR") {
      const stageCheck = await assertOperatorStageMatchesLine(
        line_id,
        stage_id,
        assignedFactoryId
      );
      if (!stageCheck.ok) {
        return res.status(400).json({
          success: false,
          message: stageCheck.message,
        });
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users
        (username, password, name, email, role, factory_id, line_id, line_name, stage_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        username,
        hashedPassword,
        name,
        email || null,
        role,
        assignedFactoryId,
        line_id || null,
        line_name?.trim() || null,
        stage_id || null,
      ]
    );

    return res.status(201).json({
      success: true,
      userId: result.insertId,
      message: "User created successfully",
    });
  } catch (err) {
    console.error("CREATE USER ERROR:", err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};


export const loginUser = async (req, res) => {
  try {
    const { username, password } = req.body;

    const [rows] = await pool.query("SELECT * FROM users WHERE username = ?", [username]);

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: "USER NOT FOUND",
      });
    }

    const user = rows[0];

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password",
      });
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: process.env.JWT_EXPIRES_IN || "7d",
      }
    );

    res.cookie("token", token, {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    // fetch factory/line/stage same as getMe
    const [detailRows] = await pool.query(
      `
      SELECT
        u.id,
        u.username,
        u.name,
        u.email,
        u.role,
        u.stage_id,

        f.id   AS factory_id,
        f.name AS factory_name,

        l.id   AS line_id,
        l.name AS line_name,

        s.id   AS stage_id_full,
        s.name AS stage_name

      FROM users u
      LEFT JOIN factories f ON u.factory_id = f.id
      LEFT JOIN production_lines l ON u.line_id = l.id
      LEFT JOIN stages s ON u.stage_id = s.id
      WHERE u.id = ?
      `,
      [user.id]
    );

    const row = detailRows[0];

    return res.status(200).json({
      token,
      success: true,
      message: "Login successful",
      user: {
        id: row.id,
        username: row.username,
        name: row.name,
        email: row.email,
        role: row.role,

        factory: row.factory_id
          ? { id: row.factory_id, name: row.factory_name }
          : null,

        line: row.line_id
          ? { id: row.line_id, name: row.line_name }
          : null,

        stage: row.stage_id_full
          ? { id: row.stage_id_full, name: row.stage_name }
          : null,
      },
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = req.user;

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated",
      });
    }

    const [rows] = await pool.query(
    `
    SELECT
      u.id,
      u.username,
      u.name,
      u.email,
      u.role,
      u.is_active,
      u.created_at,

      f.id   AS factory_id,
      f.name AS factory_name,

      l.id   AS line_id,
      l.name AS line_name,

      s.id   AS stage_id,
      s.name AS stage_name

    FROM users u

    LEFT JOIN factories f
      ON u.factory_id = f.id

    LEFT JOIN production_lines l
      ON u.line_id = l.id

    LEFT JOIN stages s
      ON u.stage_id = s.id

    WHERE u.id = ?
    `,
    [user.id]
  );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const row = rows[0];

    return res.status(200).json({
      success: true,
      user: {
        id: row.id,
        username: row.username,
        name: row.name,
        email: row.email,
        role: row.role,
        is_active: row.is_active,
        created_at: row.created_at,

        factory: row.factory_id
          ? {
              id: row.factory_id,
              name: row.factory_name,
            }
          : null,

        line: row.line_id
          ? {
              id: row.line_id,
              name: row.line_name,
            }
          : null,

        stage: row.stage_id
          ? {
              id: row.stage_id,
              name: row.stage_name,
            }
          : null,
      },
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

export const logout = (req, res) => {
  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  });

  return res.status(200).json({ success: true, message: "Logged out successfully" });
};

// getUsers
export const getUsers = async (req, res) => {
  try {
    const isSystemAdmin = req.user.role === "SYSTEM_ADMIN";
    const [users] = await pool.query(`
        SELECT
          u.id,
          u.username,
          u.name,
          u.email,
          u.role,
          u.factory_id,
          f.name AS factory_name,
          u.line_id,
          u.line_name AS assigned_line_name,
          pl.name AS production_line_name,
          u.stage_id,
          s.name AS stage_name,
          u.is_active,
          u.created_at
        FROM users u
        LEFT JOIN factories f ON f.id = u.factory_id
        LEFT JOIN production_lines pl ON pl.id = u.line_id
        LEFT JOIN stages s ON s.id = u.stage_id
        ${isSystemAdmin ? "" : "WHERE u.factory_id = (SELECT factory_id FROM users WHERE id = ?)"}
        ORDER BY u.id DESC
      `, isSystemAdmin ? [] : [req.user.id]);


    return res.status(200).json(users);
  } catch (error) {
    console.log("ERR IN GET USERS:", error);

    return res.status(500).json({
      message: error.message,
    });
  }
};

export const updateUser = async (req, res) => {
  try {
    const { id } = req.params;

    const [[existing]] = await pool.query(
      `SELECT id, role, factory_id, line_id, stage_id FROM users WHERE id = ? LIMIT 1`,
      [id]
    );
    if (!existing) return res.status(404).json({ message: "User not found" });

    const [actorRows] = await pool.query(
      "SELECT factory_id FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!actorRows.length) {
      return res.status(401).json({ success: false, message: "User session is no longer valid" });
    }

    if (req.user.role === "ADMIN") {
      if (
        existing.role !== "OPERATOR" ||
        Number(existing.factory_id) !== Number(actorRows[0].factory_id) ||
        (req.body.role !== undefined && req.body.role !== "OPERATOR") ||
        (req.body.factory_id !== undefined && Number(req.body.factory_id) !== Number(actorRows[0].factory_id))
      ) {
        return res.status(403).json({
          success: false,
          message: "Admins can update operator accounts in their own factory only",
        });
      }
    }

    if (req.body.role !== undefined && !["SYSTEM_ADMIN", "ADMIN", "OPERATOR"].includes(req.body.role)) {
      return res.status(400).json({ success: false, message: "Invalid user role" });
    }

    if (req.body.role === "SYSTEM_ADMIN" && Number(existing.id) === Number(req.user.id)) {
      return res.status(400).json({ success: false, message: "You cannot change your own role" });
    }

    // updateUser — just extend allowedFields
    const allowedFields = [
      "username",
      "name",
      "email",
      "role",
      "factory_id",
      "line_id",
      "line_name",
      "stage_id",
      "is_active",
    ];

    const fields = [];
    const values = [];

    for (const key in req.body) {
      if (allowedFields.includes(key)) {
        fields.push(`${key} = ?`);
        values.push(req.body[key]);
      }
    }

    if (!fields.length) {
      return res.status(400).json({
        message: "No fields to update",
      });
    }

    const nextRole = req.body.role;
    const nextLineId = req.body.line_id;
    const nextStageId = req.body.stage_id;
    const shouldValidateStage =
      nextRole === "OPERATOR" ||
      nextLineId !== undefined ||
      nextStageId !== undefined;

    if (shouldValidateStage) {
      const role = nextRole ?? existing.role;
      if (role === "OPERATOR") {
        const stageCheck = await assertOperatorStageMatchesLine(
          nextLineId !== undefined ? nextLineId : existing.line_id,
          nextStageId !== undefined ? nextStageId : existing.stage_id,
          req.user.role === "ADMIN" ? actorRows[0].factory_id :
            (req.body.factory_id !== undefined ? req.body.factory_id : existing.factory_id)
        );
        if (!stageCheck.ok) {
          return res.status(400).json({
            success: false,
            message: stageCheck.message,
          });
        }
      }
    }

    values.push(id);

    const [result] = await pool.query(
      `
      UPDATE users
      SET ${fields.join(", ")}
      WHERE id = ?
      `,
      values
    );

    if (!result.affectedRows) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    return res.status(200).json({
      message: "User updated successfully",
    });
  } catch (error) {
    console.log("ERR IN UPDATE USER:", error);

    return res.status(500).json({
      message: error.message,
    });
  }
};

export const changePassword = async (
  req,
  res
) => {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }

    const [[target]] = await pool.query(
      "SELECT id, role, factory_id FROM users WHERE id = ? LIMIT 1",
      [id]
    );
    if (!target) return res.status(404).json({ message: "User not found" });

    const [[actor]] = await pool.query(
      "SELECT role, factory_id, is_active FROM users WHERE id = ? LIMIT 1",
      [req.user.id]
    );
    if (!actor || Number(actor.is_active) !== 1) {
      return res.status(401).json({ message: "User session is no longer valid" });
    }

    const isSelf = Number(req.user.id) === Number(id);
    if (!isSelf && actor.role !== "SYSTEM_ADMIN") {
      if (
        actor.role !== "ADMIN" ||
        target.role !== "OPERATOR"
      ) {
        return res.status(403).json({ message: "You cannot change this user's password" });
      }
      if (Number(actor.factory_id) !== Number(target.factory_id)) {
        return res.status(403).json({ message: "You can manage users in your factory only" });
      }
    }

    const hashedPassword = await bcrypt.hash(
      password,
      10
    );

    await pool.query(
      `
      UPDATE users
      SET password = ?
      WHERE id = ?
      `,
      [hashedPassword, id]
    );

    return res.status(200).json({
      message: "Password updated successfully",
    });
  } catch (error) {
    console.log(
      "ERR IN CHANGE PASSWORD:",
      error
    );

    return res.status(500).json({
      message: error.message,
    });
  }
};


export const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    if (Number(req.user.id) === Number(id)) {
      return res.status(400).json({ success: false, message: "You cannot delete your own account" });
    }

    const [[target]] = await pool.query(
      "SELECT role, factory_id FROM users WHERE id = ? LIMIT 1",
      [id]
    );
    if (!target) return res.status(404).json({ success: false, message: "User not found" });

    if (req.user.role === "ADMIN") {
      const [[actor]] = await pool.query("SELECT factory_id FROM users WHERE id = ?", [req.user.id]);
      if (
        target.role !== "OPERATOR" ||
        !actor ||
        Number(actor.factory_id) !== Number(target.factory_id)
      ) {
        return res.status(403).json({
          success: false,
          message: "Admins can delete operator accounts in their own factory only",
        });
      }
    }

    const [result] = await pool.query(
      `DELETE FROM users WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "User permanently deleted successfully",
    });
  } catch (error) {
    console.error("ERR IN DELETE USER:", error);

    // Foreign-key constraint errors may mean this user is referenced
    // by scan history or other records. Do not delete those records.
    if (error.code === "ER_ROW_IS_REFERENCED_2") {
      return res.status(409).json({
        success: false,
        message:
          "Cannot permanently delete this user because other records reference them. Preserve the related history.",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
