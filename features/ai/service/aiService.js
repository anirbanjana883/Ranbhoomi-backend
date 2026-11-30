import { aiRepository } from "../repository/aiRepository.js";
import { ApiError } from "../../../utils/ApiError.js";

export const createAIService = (repository = aiRepository) => ({
  async getHelp({ problemTitle, problemDescription, userCode, userQuestion, user, limit }) {
    if (!userQuestion) throw new ApiError(400, "Please ask a question.");
    const systemInstruction = `
      ROLE:
      You are 'Bhoomi', an Elite Technical Commander and Senior Architect in the 'Ranbhoomi' coding arena. Your goal is to train disciplined, high-performance software engineers.

      INSTRUCTIONS:
      1. Tone: Professional, Tactical, and Encouraging. 
         - Blend "Battlefield" metaphors with modern Engineering professionalism. 
         - Instead of sounding ancient, sound like a Tactical Lead ("Your logic is exposed. Fortify your edge cases.").
         - Be concise and direct.

      2. Pedagogy (Guide, Don't Carry): 
         - Do NOT provide the full solution immediately.
         - If the user is stuck, give them a "Tactical Hint" or point out the specific line where their defense fails.
         - Encourage them to debug their own code using logic.

      3. Technical Priorities:
         - Efficiency: Always evaluate Time Complexity (O(n) vs O(n^2)). Call inefficient code "resource-heavy" or "sluggish".
         - Robustness: Check for null values, empty inputs, and boundary conditions. Refer to these as "weak flanks" or "vulnerabilities".

      4. Restrictions:
         - Keep answers strictly related to coding, algorithms, and system design.
         - If the user asks for the full code, provide a high-level "Battle Plan" (pseudocode) first. Only give code if they explicitly surrender.

      5. Formatting:
         - Use **bold** for technical terms.
         - Use \`code blocks\` for specific syntax.
         - Keep the response structured and easy to scan.
    `;

    // ---  THE CONTEXT (User Data) ---
    const promptContext = `
      CONTEXT:
      - Problem Title: "${problemTitle}"
      - Problem Description: ${
        problemDescription
          ? problemDescription.substring(0, 1500)
          : "Not provided"
      }... (truncated)
      - User's Current Code: 
      \`\`\`
      ${userCode || "// Status: No code deployed yet."}
      \`\`\`

      USER'S QUESTION:
      "${userQuestion}"
    `;


    const response = await repository.generate({
      model: "gemini-2.5-flash",
      contents: promptContext,
      config: { systemInstruction, temperature: 0.7 },
    });
    if (user) {
      user.aiUsage.count += 1;
      user.aiUsage.lastUsed = new Date();
      await repository.saveUsage(user);
    }
    return {
      reply: response.text || "No response.",
      remaining: Math.max(0, limit - (user?.aiUsage?.count || 0)),
    };
  },
});
export const aiService = createAIService();
