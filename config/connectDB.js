import "./env.js";
import mongoose from "mongoose";
export default async function connectDb() {
  mongoose.set("sanitizeFilter", true);
  await mongoose.connect(process.env.MONGODB_URL, {
    serverSelectionTimeoutMS: 10000, maxPoolSize: 20, minPoolSize: 2,
    autoIndex: process.env.NODE_ENV !== "production",
  });
  console.log("MongoDB connected");
}

