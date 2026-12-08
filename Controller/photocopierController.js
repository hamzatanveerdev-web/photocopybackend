const { poolPromise, sql } = require("../db");
const dotenv = require("dotenv");
dotenv.config();

const getallusersphotocopiers = async (req, res) => {
 const {user_id}  = req.query;
  if (!user_id) {
    return res.status(400).json({
        status: 400,
        message: "user_id is required",
    });

    }
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT * FROM usersphotocopiers WHERE user_ids = '${user_id}';
        `);
        res.status(200).json({
            success: true,
            data: result.recordset,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({
            success: false,
            error: err.message,
        });
    }
};



const getaddress = async (req, res) => {
  const { latitude, longitude } = req.query;

  // Empty values reject karo, kyunki Number("") ka result 0 hota hai.
  if (
    typeof latitude !== "string" || !latitude.trim() ||
    typeof longitude !== "string" || !longitude.trim()
  ) {
    return res.status(400).json({ message: "Both coordinates are required" });
  }

  const lat = Number(latitude);
  const lon = Number(longitude);

  if (
    !Number.isFinite(lat) || lat < -90 || lat > 90 ||
    !Number.isFinite(lon) || lon < -180 || lon > 180
  ) {
    return res.status(400).json({ message: "Invalid coordinates" });
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ message: "Address lookup is not configured" });
  }

  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      format: "json",
      limit: "1",
      apiKey,
    });

    const response = await fetch(
      `https://api.geoapify.com/v1/geocode/reverse?${params}`,
      { signal: AbortSignal.timeout(10000) }
    );

    if (!response.ok) {
      return res.status(502).json({ message: "Address lookup failed" });
    }

    const data = await response.json();
    const address = data.results?.[0]?.formatted;

    if (!address) {
      return res.status(404).json({ message: "No address found for this location" });
    }

    return res.json({ address });
  } catch {
    return res.status(502).json({ message: "Address lookup failed" });
  }
};

module.exports = { getallusersphotocopiers, getaddress };
