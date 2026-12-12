import { pool } from "../DB/config/mysql.config.js";

const editableStatuses = ["PLANNED", "RUNNING", "PAUSED"];

async function loadOrder(conn, id, userId, lock = false) {
  const [rows] = await conn.query(
    `SELECT po.* FROM production_orders po
     JOIN users u ON u.factory_id = po.factory_id
     WHERE po.id = ? AND u.id = ? ${lock ? "FOR UPDATE" : ""}`,
    [id, userId]
  );
  return rows[0];
}

async function loadFlow(conn, order) {
  const [rows] = await conn.query(
    `SELECT psf.line_id, pl.name AS line_name, psf.stage_id,
            s.name AS stage_name, psf.sequence_no
     FROM product_stage_flow psf
     JOIN stages s ON s.id = psf.stage_id AND s.line_id = psf.line_id
     JOIN production_lines pl ON pl.id = psf.line_id
     WHERE psf.product_id = ? AND s.factory_id = ? AND pl.factory_id = ?
       AND s.is_active = 1 AND pl.is_active = 1
     ORDER BY pl.name, psf.sequence_no`,
    [order.product_id, order.factory_id, order.factory_id]
  );
  return rows;
}

export async function getProductionOrderRoute(req, res) {
  try {
    const order = await loadOrder(pool, req.params.id, req.user?.id);
    if (!order) return res.status(404).json({ message: "Production order not found in your factory" });
    const [stages] = await pool.query(
      `SELECT pos.*, s.line_id, pl.name AS line_name, s.name AS stage_name
       FROM production_order_stages pos
       JOIN stages s ON s.id = pos.stage_id
       JOIN production_lines pl ON pl.id = s.line_id
       WHERE pos.production_order_id = ? ORDER BY pos.sequence_order`, [order.id]
    );
    res.json({ data: { order, stages, availableStages: await loadFlow(pool, order) } });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
}

export async function updateProductionOrderRoute(req, res) {
  const lineIds = req.body.lineIds;
  if (!Array.isArray(lineIds) || !lineIds.length ||
      lineIds.some(id => !Number.isSafeInteger(id) || id < 1) ||
      new Set(lineIds).size !== lineIds.length) {
    return res.status(400).json({ message: "Choose each production line once, in production order" });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const order = await loadOrder(conn, req.params.id, req.user?.id, true);
    if (!order) {
      await conn.rollback();
      return res.status(404).json({ message: "Production order not found in your factory" });
    }
    if (!editableStatuses.includes(order.status)) {
      throw new Error("Routes can be edited for planned, running or paused orders");
    }
    const flow = await loadFlow(conn, order);
    const nextStages = lineIds.flatMap(id => flow.filter(stage => Number(stage.line_id) === id));
    if (lineIds.some(id => !flow.some(stage => Number(stage.line_id) === id))) {
      throw new Error("Every selected line needs an active Product Stage Flow for this product");
    }
    const [current] = await conn.query(
      `SELECT pos.* FROM production_order_stages pos
       WHERE pos.production_order_id = ? ORDER BY pos.sequence_order FOR UPDATE`, [order.id]
    );
    const [scans] = await conn.query(
      `SELECT DISTINCT stage_id FROM scan_history WHERE production_order_id = ? FOR UPDATE`, [order.id]
    );
    const scannedIds = new Set(scans.map(row => Number(row.stage_id)));
    let protectedCount = 0;
    current.forEach((stage, index) => {
      if (scannedIds.has(Number(stage.stage_id)) || stage.status === "COMPLETED" ||
          Number(stage.next_expected_sequence) > 1) protectedCount = index + 1;
    });
    if (scans.some(scan => !current.some(stage => Number(stage.stage_id) === Number(scan.stage_id)))) {
      throw new Error("This order has scans outside its saved route. Review its scan history before changing the route");
    }
    if (current.slice(0, protectedCount).some((stage, index) =>
      Number(stage.stage_id) !== Number(nextStages[index]?.stage_id))) {
      throw new Error("Production has already reached this route. Keep all stages through the last started stage in their current order, then add or change upcoming lines");
    }
    // Keep scanned stage rows and their sequence counters intact.
    await conn.query(
      `DELETE FROM production_order_stages WHERE production_order_id = ? AND sequence_order > ?`,
      [order.id, protectedCount]
    );
    const upcoming = nextStages.slice(protectedCount).map((stage, index) =>
      [order.id, stage.stage_id, protectedCount + index + 1, 1, order.status === "PLANNED" ? "PENDING" : "RUNNING"]);
    if (upcoming.length) {
      await conn.query(
        `INSERT INTO production_order_stages
         (production_order_id, stage_id, sequence_order, next_expected_sequence, status) VALUES ?`,
        [upcoming]
      );
    }
    await conn.query(
      `UPDATE production_orders SET line_id = ?, route_configured = 1 WHERE id = ?`,
      [lineIds[0], order.id]
    );
    await conn.commit();
    res.json({ message: "Production route updated successfully" });
  } catch (error) {
    await conn.rollback();
    res.status(400).json({ message: error.message });
  } finally {
    conn.release();
  }
}
