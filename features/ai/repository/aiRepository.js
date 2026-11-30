import { GoogleGenAI } from "@google/genai";

let client;
export const aiRepository = {
  generate: (request) => {
    client ||= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    return client.models.generateContent(request);
  },
  saveUsage: (user) => user.save(),
};
