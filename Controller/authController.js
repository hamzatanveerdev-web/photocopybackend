const { poolPromise } = require("../db");
const dotenv = require("dotenv");
dotenv.config();
//const nodemailer = require("nodemailer");
// const { randomInt } = require("crypto");

// const createMailTransporter = () => {
//   const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
//   if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
//     throw new Error("SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS must be configured");
//   }

//   return nodemailer.createTransport({
//     host: SMTP_HOST,
//     port: Number(SMTP_PORT),
//     secure: process.env.SMTP_SECURE === "true" || Number(SMTP_PORT) === 465,
//     auth: { user: SMTP_USER, pass: SMTP_PASS },
//   }); 
// };

// const hashOtp = (otp) => createHash("sha256").update(otp).digest();

//login teacher
const teacherlogin = async (req, res) => {
  const name = req.query.name;
  const password = req.query.password;

  if (!name && !password) {
    return res.status(400).json({
      success: false,
      message: "Name and Employee number missing ",
    });
  }

  if (!name) {
    return res.status(400).json({
      success: false,
      message: "Name is missing ",
    });
  }

  if (!password) {
    return res.status(400).json({
      success: false,
      message: " Employee number is missing ",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool
      .request().query(
        `SELECT Emp_no, Emp_firstname+' '+Emp_lastname as fullname FROM EMPMTR WHERE Emp_no ='${password}'`,
      );
    if (result.recordset.length > 0) {
      res.status(200).json({
        success: true, 
        message: "Login successful",
        data: result.recordset,
      });
    } else {
      res.status(400).json({ success: false, message: "Invalid credentials" });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

// shopkeeper login
async function ShopkeeperLogin(req, res) {
  const name = req.query.name;
  const password = req.query.password;

  if (!name && !password) { 
    return res.status(400).json({
      success: false,
      message: "Name and password missing",
    });
  }

  if (!name) {
    return res.status(400).json({
      success: false,
      message: "name is missing",
    });
  }

  if (!password) {
    return res.status(400).json({
      success: false,
      message: " password is missing ",
    });
  }
  try {
    const pool = await poolPromise;
    const result = await pool
      .request().query(`
        SELECT id, photocopier_name, shop_name, email
        FROM Photocopier
        WHERE photocopier_name = '${name}' AND password = '${password}'
      `); 
    if (result.recordset.length > 0) {
      res.status(200).json({
        success: true,
        message: "Login successful",
        data: result.recordset, 
      });
    } else {
      res.status(400).json({ success: false, message: "Invalid credentials" });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}

// student login function
async function Login(req, res) {
 const {username, regno} = req.body;
 console.log(username, regno);
  if (!username && !regno) {
    return res.status(400).json({
      success: false,
      message: "Name and Arid number missing ",
    });
  }

  if (!username) {
    return res.status(400).json({
      success: false,
      message: "Name is missing ",
    });
  }

  if (!regno) {
    return res.status(400).json({
      success: false,
      message: "Name and Arid number missing ",
    }); 
  }

  if (!regno) {
    return res.status(400).json({
      success: false,
      message: " Arid number is missing ",
    });
  }

  try {
    console.log(username, regno);
    const pool = await poolPromise;

    const result = await pool
      .request().query(
        `SELECT Reg_no,Semester_no, St_firstname+' '+St_lastname as fullname FROM STMTR WHERE REG_NO = '${regno}' `,
      );
    if (result.recordset.length > 0) {
      res.status(200).json({
        success: true,
        message: "Login successful",
        data: result.recordset[0],
      });
    } else {
      res.status(400).json({ success: false, message: "Invalid credentials" });
    }
  } catch (err) {
    console.error(err);

    res.status(500).json({ error: err.message });
  }
}

async function registerShopkeeper(req, res) {
  const {
    photocopier_name,
    shop_name,
    email,
    password,
    phone,
    address,
    latitude,
    longitude,
  } = req.body;

  if (
    !photocopier_name ||
    !shop_name ||
    !email ||
    !password ||
    typeof address !== "string" ||
    !address.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Name, shop name, email, password and address are required",
    });
  }



  try {
    const pool = await poolPromise;

    // Use parameters instead of putting user input inside SQL strings.
    const existingShopkeeper = await pool
      .request()
      .input("email", email)
      .query("SELECT id FROM Photocopier WHERE email = @email");

    if (existingShopkeeper.recordset.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Email already registered",
      });
    }

    let lat;
    let lng;

    const hasLatitude =
      latitude !== undefined && latitude !== null && latitude !== "";

    const hasLongitude =
      longitude !== undefined && longitude !== null && longitude !== "";

    if (hasLatitude || hasLongitude) {
      // Current location: frontend must send both coordinates.
      if (!hasLatitude || !hasLongitude) {
        return res.status(400).json({
          success: false,
          message: "Both latitude and longitude are required",
        });
      }

      lat = Number(latitude);
      lng = Number(longitude);
 } else {
  // API key backend ki .env file se lo.
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;

  // Key missing ho to existing catch block error handle karega.
  if (!apiKey) {
    throw new Error("GEOAPIFY_API_KEY is not configured");
  }

  // URLSearchParams address ke spaces aur commas ko URL ke liye encode karta hai.
  const params = new URLSearchParams({
    text: address.trim(),     // Shopkeeper ka likha hua address
    filter: "countrycode:pk", // Search sirf Pakistan mein karo
    format: "json",          // Response JSON mein chahiye
    limit: "1",              // Sirf pehla matching address chahiye
    apiKey,                  // Geoapify ki API key
  });

  // Geoapify ko request bhejo. 10 seconds ke baad request cancel ho jayegi.
  const response = await fetch(
    `https://api.geoapify.com/v1/geocode/search?${params}`,
    { signal: AbortSignal.timeout(10000) }
  );

  // Geoapify request fail ho to existing catch block error handle karega.
  if (!response.ok) {
    throw new Error(`Geoapify request failed (${response.status})`);
  }

  // Response ko JavaScript object mein convert karo.
  const data = await response.json();

  // Geoapify ke results array se pehla match lo.
  const match = data.results?.[0];
console.log("Geoapify match:", {
  address: match?.formatted,
  latitude: match?.lat,
  longitude: match?.lon,
});
  // Match na mile to registration form ko clear message bhejo.
  if (!match) {
    return res.status(400).json({
      success: false,
      message: "Address not found. Enter a complete address or use current location",
    });
  }

  // Geoapify longitude ko `lon` ke naam se bhejta hai.
  lat = match.lat;
  lng = match.lon;
}
    // Validate coordinates before saving.
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid location coordinates",
      });
    }

    // Save shopkeeper and wallet together.
  

    const savedata = await pool.request()
    
      .query(`
        INSERT INTO Photocopier (
          photocopier_name, shop_name, email, password,
          phone, address, latitude, longitude
        )
        OUTPUT INSERTED.id AS photocopier_id
        VALUES (
          '${photocopier_name}', '${shop_name}', '${email}', '${password}',
          '${phone}', '${address}', ${lat}, ${lng}
        )
      `);

    const photocopier_id = savedata.recordset[0].photocopier_id;

    await pool.request()
      .input("user_ref_id", photocopier_id)
      .input("user_type", "shopkeeper")
      .query(`
        INSERT INTO Wallet (user_ref_id, balance, user_type)
        VALUES (@user_ref_id, 0, @user_type)
      `);

  

    return res.status(201).json({
      success: true,
      message: "Shopkeeper registered and wallet created successfully",
      photocopier_id,
      latitude: lat,
      longitude: lng,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Registration failed. Please try again",
    });
  }
}




module.exports = {
  teacherlogin,
  ShopkeeperLogin,
  Login,
  registerShopkeeper,
  //verifyShopkeeperOtp,
};
