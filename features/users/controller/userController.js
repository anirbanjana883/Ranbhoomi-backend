import { userService, UserServiceError } from "../service/userService.js";

const errorStatuses = { UNAUTHENTICATED: 401, INVALID: 400, NOT_FOUND: 404, FORBIDDEN: 403 };

export const getCurrentUser = async (req, res) => {
  try {
    return res.status(200).json(await userService.getCurrentUser(req.userId));
  } catch (error) {
    if (error instanceof UserServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: `GetCurrentUser error ${error}` });
  }
};

export const updateProfile = async (req, res) => {
  try {
    return res.status(200).json(await userService.updateProfile(req.userId, req.body, req.file));
  } catch (error) {
    if (error instanceof UserServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    // Handle potential duplicate username error
    if (error.code === 11000 && error.keyPattern && error.keyPattern.username) {
      return res.status(400).json({ message: "Username is already taken." });
    }
    return res.status(500).json({ message: `Update profile error ${error}` });
  }
};

export const getUserProfile = async (req, res) => {
  try {
    return res.status(200).json(await userService.getUserProfile(req.userId, req.params.username));
  } catch (error) {
    if (error instanceof UserServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    console.error("Profile Error:", error);
    return res.status(500).json({ message: `GetUserProfile error: ${error.message}` });
  }
};

export const getSolvedProblems = async (req, res) => {
  try {
    return res.status(200).json(await userService.getSolvedProblems(req.userId));
  } catch (error) {
    if (error instanceof UserServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    console.error("Error fetching solved problems:", error);
    res.status(500).json({ message: "Server error" });
  }
};
