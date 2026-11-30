import { aiService } from "../service/aiService.js";

export const getAIHelp = async (req, res) => {
  try {
    return res.status(200).json(await aiService.getHelp({
      problemTitle: req.body.problemTitle,
      problemDescription: req.body.problemDescription,
      userCode: req.body.userCode,
      userQuestion: req.body.userQuestion,
      user: req.userFull,
      limit: req.planLimit,
    }));
  } catch (error) {
    if (error.statusCode === 400) return res.status(400).json({ message: error.message });
    console.error("AI Controller Error:", error);
    return res.status(500).json({ message: "Bhoomi is currently meditating. Try again later." });
  }
};
