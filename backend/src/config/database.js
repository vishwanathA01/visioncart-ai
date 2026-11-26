const mongoose = require("mongoose");
const env = require("./env");

mongoose.set("strictQuery", true);

async function connectDatabase() {
  if (!env.mongoUri) throw new Error("MONGODB_URI is required in production");
  try {
    await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 6000 });
  } catch (error) {
    const hint = env.isProd ? "" : "\n  → Start MongoDB locally (e.g. `brew services start mongodb-community`) or set MONGODB_URI in backend/.env";
    throw new Error(`Could not connect to MongoDB: ${error.message}${hint}`);
  }
  const { host, name } = mongoose.connection;
  console.log(`MongoDB connected (${host}/${name})`);
}

module.exports = connectDatabase;
