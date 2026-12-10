import mysql from "mysql2/promise";
import dotenv from "dotenv";
dotenv.config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "pcb_user",
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || "pcb-mes-gn",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

const connectDB = async () => {
  try {
    const connection = await pool.getConnection();
    const [routeColumn] = await connection.query(
      "SHOW COLUMNS FROM production_orders LIKE 'route_configured'"
    );
    const [reassignmentColumn] = await connection.query(
      "SHOW COLUMNS FROM production_order_items LIKE 'reassigned_to_order_id'"
    );
    const [idempotencyColumn] = await connection.query(
      "SHOW COLUMNS FROM ict_results LIKE 'connector_result_key'"
    );
    connection.release();

    if (!routeColumn.length || !reassignmentColumn.length || !idempotencyColumn.length) {
      throw new Error(
        "Required production-order migrations are missing. Run `npm run migrate` before starting the MES server."
      );
    }

    console.log("MySQL connected successfully");
  } catch (err) {
    console.error("MySQL connection failed:", err.message);
    pool.end().catch(() => {});
    process.exit(1);
  }
};

export { pool, connectDB };
export default pool;


