export class AdminServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const createAdminService = ({ repository, sendMail = async (...args) => (await import("../../../config/sendMail.js")).default(...args) } = {}) => {
  const requestAdmin = async (userId, reason) => {
    const adminRepository = repository ?? (await import("../repository/adminRepository.js")).adminRepository;
  
    const existingRequest = await adminRepository.findPendingRequest(userId);
    if (existingRequest) {
      throw new AdminServiceError("INVALID", "You already have a pending admin request.");
    }
  
    const user = await adminRepository.findUserById(userId);
    if (!user) throw new AdminServiceError("NOT_FOUND", "User not found");
  
    const adminRequest = await adminRepository.createRequest({
      userId: user._id,
      email: user.email,
      reason,
    });
  
    return {
      message: "Admin request submitted successfully",
      adminRequest,
    };
  };
  
  const listPendingRequests = async () => {
    const adminRepository = repository ?? (await import("../repository/adminRepository.js")).adminRepository;
    const requests = await adminRepository.listPendingRequests();
    return requests;
  };
  
  const approveRequest = async (requestId) => {
    const adminRepository = repository ?? (await import("../repository/adminRepository.js")).adminRepository;
  
    const request = await adminRepository.findRequestById(requestId);
    if (!request) throw new AdminServiceError("NOT_FOUND", "Request not found");
  
    request.status = "approved";
    request.reviewedAt = Date.now();
    await adminRepository.saveRequest(request);
  
    const user = await adminRepository.findUserById(request.userId);
    user.role = "admin";
    await adminRepository.saveUser(user);
  
    const subject = " Admin Access Approved - Ranbhoomi";
    const html = `
      <h2>Hello ${user.name},</h2>
      <p>Congratulations! Your request for <strong>Admin Access</strong> has been approved.</p>
      <p>You can now log in and access the admin dashboard.</p>
      <br>
      <p>- The Ranbhoomi Team</p>
    `;
    const text = `Hello ${user.name}, your admin access request has been approved. You can now access the admin dashboard. - The Ranbhoomi Team`;
  
    await sendMail(user.email, subject, html, text);
  
    return { message: "Admin request approved", user };
  };
  
  const rejectRequest = async (requestId) => {
    const adminRepository = repository ?? (await import("../repository/adminRepository.js")).adminRepository;
  
    const request = await adminRepository.findRequestById(requestId);
    if (!request) throw new AdminServiceError("NOT_FOUND", "Request not found");
  
    request.status = "rejected";
    request.reviewedAt = Date.now();
    await adminRepository.saveRequest(request);
  
    const user = await adminRepository.findUserById(request.userId);
  
    const subject = " Admin Access Request Rejected - Ranbhoomi";
    const html = `
      <h2>Hello ${user.name},</h2>
      <p>We regret to inform you that your request for <strong>Admin Access</strong> has been rejected.</p>
      <p>If you believe this was a mistake, please contact the support team.</p>
      <br>
      <p>- The Ranbhoomi Team</p>
    `;
    const text = `Hello ${user.name}, your admin access request has been rejected. Please contact support if you have questions. - The Ranbhoomi Team`;
  
    await sendMail(user.email, subject, html, text);
  
    return { message: "Admin request rejected" };
  };
  
  const getAllUsers = async (userId) => {
    const adminRepository = repository ?? (await import("../repository/adminRepository.js")).adminRepository;
  
    const users = await adminRepository.findOtherUsers(userId);
    return users;
  };
  
  const updateUserRole = async (actorId, userId, role) => {
    const adminRepository = repository ?? (await import("../repository/adminRepository.js")).adminRepository;
  
    if (!["user", "admin"].includes(role)) {
      throw new AdminServiceError("INVALID", "Invalid role specified. Can only set to 'user' or 'admin'.");
    }
  
    if (userId === actorId) {
       throw new AdminServiceError("INVALID", "Cannot change your own role here.");
    }
  
    const userToUpdate = await adminRepository.findUserById(userId);
    if (!userToUpdate) {
      throw new AdminServiceError("NOT_FOUND", "User not found");
    }
    if (userToUpdate.role === 'master') {
       throw new AdminServiceError("FORBIDDEN", "Cannot change the role of another master account.");
    }
  
    userToUpdate.role = role;
    await adminRepository.saveUser(userToUpdate);
  
     const updatedUser = await adminRepository.findSafeUserById(userId);
  
    return { message: `User role updated to ${role}`, user: updatedUser };
  };

  return { requestAdmin, listPendingRequests, approveRequest, rejectRequest, getAllUsers, updateUserRole };
};

export const adminService = createAdminService();
export const { requestAdmin, listPendingRequests, approveRequest, rejectRequest, getAllUsers, updateUserRole } = adminService;
