import { adminService, AdminServiceError } from "../service/adminService.js";

const errorStatuses = { UNAUTHENTICATED: 401, INVALID: 400, NOT_FOUND: 404, FORBIDDEN: 403 };

export const requestAdmin = async (req, res) => {
  try {
    return res.status(201).json(await adminService.requestAdmin(req.userId, req.body.reason));
  } catch (error) {
    if (error instanceof AdminServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: `Request admin error: ${error}` });
  }
};

export const listPendingRequests = async (req, res) => {
  try {
    return res.status(200).json(await adminService.listPendingRequests());
  } catch (error) {
    if (error instanceof AdminServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res
      .status(500)
      .json({ message: `List pending requests error: ${error}` });
  }
};

export const approveRequest = async (req, res) => {
  try {
    return res.status(200).json(await adminService.approveRequest(req.params.requestId));
  } catch (error) {
    if (error instanceof AdminServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: `Approve request error: ${error}` });
  }
};

export const rejectRequest = async (req, res) => {
  try {
    return res.status(200).json(await adminService.rejectRequest(req.params.requestId));
  } catch (error) {
    if (error instanceof AdminServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: `Reject request error: ${error}` });
  }
};

export const getAllUsers = async (req, res) => {
  try {
    return res.status(200).json(await adminService.getAllUsers(req.userId));
  } catch (error) {
    if (error instanceof AdminServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: `Get all users error: ${error.message}` });
  }
};

export const updateUserRole = async (req, res) => {
  try {
    return res.status(200).json(await adminService.updateUserRole(req.userId, req.params.userId, req.body.role));
  } catch (error) {
    if (error instanceof AdminServiceError) {
      return res.status(errorStatuses[error.code]).json({ message: error.message });
    }
    return res.status(500).json({ message: `Update user role error: ${error.message}` });
  }
};
