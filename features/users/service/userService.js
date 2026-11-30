export class UserServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const createUserService = ({ repository, uploadOnCloudinary = async (path) => (await import("../../../config/cloudinary.js")).default(path) } = {}) => {
  const getCurrentUser = async (userId) => {
    const userRepository = repository ?? (await import("../repository/userRepository.js")).userRepository;
    if (!userId) {
      throw new UserServiceError("UNAUTHENTICATED", "Not authenticated");
    }
    const user = await userRepository.findSafeUserById(userId)
    if (!user) {
      throw new UserServiceError("NOT_FOUND", "user not found");
    }
    return user;
  };
  
  const updateProfile = async (userId, profile, photo) => {
    const userRepository = repository ?? (await import("../repository/userRepository.js")).userRepository;
    const { description, name, username, github, linkedin } = profile;
    let photoUrl;
  
    if (photo) {
  
      photoUrl = await uploadOnCloudinary(photo.path);
    }
  
    const user = await userRepository.findUserById(userId);
    if (!user) {
      throw new UserServiceError("NOT_FOUND", "User not found");
    }
  
    if (name !== undefined) user.name = name;
    if (description !== undefined) user.description = description;
    if (github !== undefined) user.github = github;
    if (linkedin !== undefined) user.linkedin = linkedin;
    if (photoUrl) user.photoUrl = photoUrl;
  
    if (username && username !== user.username) {
      const existingUser = await userRepository.findUserByUsername(username);
      if (existingUser) {
        throw new UserServiceError("INVALID", "Username is already taken.");
      }
      user.username = username;
    }
  
    await userRepository.saveUser(user);
  
    const updatedUser = await userRepository.findSafeUserById(userId);
    return updatedUser;
  
  };
  
  const getUserProfile = async (userId, username) => {
    const userRepository = repository ?? (await import("../repository/userRepository.js")).userRepository;
    let user;
  
    if (username) {
      user = await userRepository.findPublicUserByUsername(username);
    } else {
      user = await userRepository.findSafeUserById(userId);
    }
  
    if (!user) {
      throw new UserServiceError("NOT_FOUND", "User not found");
    }
  
    let adminStatus = 'none';
    if (!username) {
        try {
            const pendingRequest = await userRepository.findPendingRequest(user._id);
            if (pendingRequest) adminStatus = 'pending';
        } catch (err) {}
    }
  
    const userObj = user.toObject();
    userObj.adminRequestStatus = adminStatus;
  
    const submissions = await userRepository.findSubmissions(user._id);
  
    const solvedProblemIds = new Set();
    let easy = 0, medium = 0, hard = 0, superHard = 0;
  
    submissions.forEach((sub) => {
      if (sub.status === "Accepted" && sub.problem) {
        const probId = sub.problem._id.toString();
        if (!solvedProblemIds.has(probId)) {
          solvedProblemIds.add(probId);
          const diff = sub.problem.difficulty;
          if (diff === "Easy") easy++;
          else if (diff === "Medium") medium++;
          else if (diff === "Hard") hard++;
          else if (diff === "Super Hard") superHard++;
        }
      }
    });
  
    const submissionMap = {};
    submissions.forEach((sub) => {
      const date = sub.createdAt.toISOString().split("T")[0];
      submissionMap[date] = (submissionMap[date] || 0) + 1;
    });
  
    const heatmapData = Object.keys(submissionMap).map((date) => ({
      date,
      count: submissionMap[date],
    }));
  
    const recentActivity = submissions.slice(0, 5).map((sub) => ({
      _id: sub._id,
      title: sub.problem ? sub.problem.title : "Deleted Problem",
      slug: sub.problem ? sub.problem.slug : "#",
      status: sub.status,
      date: sub.createdAt,
      language: sub.language
    }));
  
    const contestRankings = await userRepository.findContestRankings(user._id);
  
    const contestHistory = contestRankings.map(cr => {
        if (!cr.contest) return null; // Handle deleted contests
  
        const userEntry = cr.rankings.find(r => r.user.toString() === user._id.toString());
        if (!userEntry) return null;
  
        return {
            contestId: cr.contest._id,
            title: cr.contest.title,
            slug: cr.contest.slug,
            date: cr.contest.startTime,
            rank: userEntry.rank,
            score: userEntry.totalScore,
            totalParticipants: cr.rankings.length
        };
    })
    .filter(c => c !== null)
    .sort((a, b) => new Date(b.date) - new Date(a.date)); // Newest first
  
    return {
      user: userObj,
      stats: {
        totalSolved: solvedProblemIds.size,
        easy,
        medium,
        hard,
        superHard,
        heatmap: heatmapData,
        recent: recentActivity,
        contestHistory
      }
    };
  
  };
  
  const getSolvedProblems = async (userId) => {
    const userRepository = repository ?? (await import("../repository/userRepository.js")).userRepository;
    const submissions = await userRepository.findAcceptedSubmissions(userId);
  
    const solvedProblemIds = [...new Set(submissions.map(s => s.problem.toString()))];
  
    return solvedProblemIds;
  };

  return { getCurrentUser, updateProfile, getUserProfile, getSolvedProblems };
};

export const userService = createUserService();
export const { getCurrentUser, updateProfile, getUserProfile, getSolvedProblems } = userService;
