const sql = require('mssql/msnodesqlv8');
const config = require('./sqlconnection');

console.log("Connecting to the database...");

async function connectDB() {
    try {
        const pool = await new sql.ConnectionPool(config).connect();

        console.log("✅ Database Connected");

        return pool;
    } catch (err) {
        console.error("❌ DB Connection Failed:", err);
        throw err;
    }
}

const poolPromise = connectDB();

module.exports = {
    sql,
    poolPromise
};