// index.js
const dotenv = require('dotenv');
dotenv.config();
const express = require('express');
const cors = require('cors');
const routes = require('./Routes/routes');
const app = express();

const PORT = 3000;
 
app.use(cors()); // Enable CORS for all routes

app.use(express.json()); // Parse JSON bodies
app.use("/uploads", express.static("uploads"));
app.use('/api', routes); 



require("./cron/scheduleprinting"); 
app.get('/', (req, res) => {
    res.send('Hello World!');
});
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});