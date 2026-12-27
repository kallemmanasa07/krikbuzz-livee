
const pool = require("./db");

async function testDatabase() {
    try {
        const result = await pool.query(
            "SELECT current_database() AS database"
        );

        console.log("Database connected:", result.rows[0].database);
    } catch (error) {
        console.error("Database connection failed:", error.message);
    } finally {
        await pool.end();
    }
}

testDatabase();
