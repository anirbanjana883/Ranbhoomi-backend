import { tagService } from "../service/tagService.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";

export const getAllProblemTags = (req, res) => {
  try {
    return res.status(200).json(new ApiResponse(200, tagService.getProblemTags()));
  } catch (error) {
    console.error("Error fetching problem tags:", error);
    return res.status(500).json({ message: "Failed to load problem tags." });
  }
};
export const getAllCompanyTags = (req, res) => {
  try {
    return res.status(200).json(new ApiResponse(200, tagService.getCompanyTags()));
  } catch (error) {
    console.error("Error fetching company tags:", error);
    return res.status(500).json({ message: "Failed to load company tags." });
  }
};
