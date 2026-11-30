import * as problemRepository from "../repository/problemRepository.js";
import { generateProblemCodes } from "../../../utils/codeGenerator.js";

import {
  ALLOWED_PROBLEM_TAGS,
  normalizeProblemTag,
} from "../../../config/problemTags.js";
import {
  ALLOWED_COMPANY_TAGS,
  normalizeCompanyTag,
} from "../../../config/companyTags.js";
import redisClient from "../../../config/redis.js"; 
import { ApiError } from "../../../utils/ApiError.js";


// FAANG Transaction Options
const txnOptions = {
    readConcern: { level: "snapshot" },
    writeConcern: { w: "majority" }
};

// ---  GET ALL PROBLEMS (Pagination, Text Index, Lean) --- 
export const getAllProblems = async (query) => {
    const page = Math.min(100000, Math.max(1, Number.parseInt(query.page, 10) || 1));
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const { difficulty, tags, company, search } = query;
    const filter = { 
        isPublished: true, 
        isDeleted: { $ne: true } 
    }; 

    if (difficulty && ["Easy", "Medium", "Hard", "Super Hard"].includes(difficulty)) {
        filter.difficulty = difficulty;
    }
    if (tags) {
        const tagsArray = tags.split(",").map(tag => tag.trim().toLowerCase());
        filter.tags = { $all: tagsArray };
    }
    if (company) filter.companyTags = company.trim().toLowerCase();
    
    // Uses the text index (O(log N)) instead of regex (O(N) COLLSCAN)
    if (search) filter.$text = { $search: search }; 

    const problems = await problemRepository.findPublicProblems(filter, skip, limit); 

    return problems;
};

// ---  GET ALL PROBLEMS (Admin Only) --- 
export const getAllProblemsAdmin = async (query) => {
    const page = Math.min(100000, Math.max(1, Number.parseInt(query.page, 10) || 1));
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50)); 
    const skip = (page - 1) * limit;

    const { difficulty, tags, company, search } = query;
    const filter = { 
        isDeleted: { $ne: true } 
    }; 

    if (difficulty && ["Easy", "Medium", "Hard", "Super Hard"].includes(difficulty)) filter.difficulty = difficulty;
    if (tags) filter.tags = { $all: tags.split(",").map(tag => tag.trim().toLowerCase()) };
    if (company) filter.companyTags = company.trim().toLowerCase();
    if (search) filter.$text = { $search: search }; 

    const problems = await problemRepository.findAdminProblems(filter, skip, limit); 

    return problems;
};

// ---  GET problem by slug  ---  
export const getProblemBySlug = async (slug) => {
    const cacheKey = `public:problem:v2:${slug}`;

    let cachedProblem = await redisClient.get(cacheKey);
    if (cachedProblem) {
        return cachedProblem;
    }

    //  Cache Miss
    const lockKey = `lock:problem:${slug}`;
    const gotLock = await redisClient.set(lockKey, "1", { nx: true, ex: 5 }); 

    if (!gotLock) {
        // Poll every 50ms, up to 4 times (200ms total wait)
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 50));
            cachedProblem = await redisClient.get(cacheKey);
            if (cachedProblem) {
                return cachedProblem;
            }
        }
    }

    // DB Fetch 
    const problem = await problemRepository.findPublicProblemBySlug(slug);

    if (!problem) {
        throw new ApiError(404, "Problem not found");
    }

    // Cache and Release Lock 
    if (gotLock) {
    await redisClient.set(cacheKey, JSON.stringify(problem), { ex: 600 }); 
    await redisClient.del(lockKey);
}

    return problem;
};

// ---  GET SINGLE PROBLEM FOR EDITING (Admin Only) ---
export const getProblemForEdit = async (slug) => {
    
    //  FIX: Changed 'false' to '{ $ne: true }' to catch older documents!
    const problem = await problemRepository.findProblemForEdit(slug); 

    if (!problem) throw new ApiError(404, "Problem not found");
    
    return problem;
};

// --- CREATE PROBLEM (Strict DSL Generation Mode) (Admin/Master Only) ---
export const createProblem = async (data) => {
    const session = await problemRepository.startSession();
    let createdProblem;

    await session.withTransaction(async () => {
        const { 
            title, description, difficulty, tags, companyTags, 
            signature, testCasesData, solution, 
            isPremium, isPublished, originContest,
            timeLimit, memoryLimit 
        } = data;

        // siggnature validation
        if (!signature || !signature.functionName || !signature.returnType || !Array.isArray(signature.parameters)) {
            throw new ApiError(400, "Problem signature (functionName, returnType, parameters) is strictly required to auto-generate execution code.");
        }

        const { starterCode, driverCode } = generateProblemCodes(signature);

        if (!title || !description || !difficulty || !testCasesData || !Array.isArray(testCasesData) || testCasesData.length === 0) {
            throw new ApiError(400, "Missing required fields: title, description, difficulty, and at least one test case.");
        }

        // Validate & Normalize Problem Tags
        let validatedTags = [];
        if (tags && Array.isArray(tags)) {
            validatedTags = tags.map(tag => normalizeProblemTag(tag)).filter(tag => tag !== null);
            const invalidTags = validatedTags.filter(tag => !ALLOWED_PROBLEM_TAGS.includes(tag));
            if (invalidTags.length > 0) throw new ApiError(400, `Invalid problem tags: ${invalidTags.join(", ")}`);
        } else if (tags) throw new ApiError(400, "Problem tags must be an array.");

        // Validate & Normalize Company Tags
        let validatedCompanyTags = [];
        if (companyTags && Array.isArray(companyTags)) {
            validatedCompanyTags = companyTags.map(tag => normalizeCompanyTag(tag)).filter(tag => tag !== null);
            const invalidCompanies = validatedCompanyTags.filter(tag => !ALLOWED_COMPANY_TAGS.includes(tag));
            if (invalidCompanies.length > 0) throw new ApiError(400, `Invalid company tags: ${invalidCompanies.join(", ")}`);
        } else if (companyTags) throw new ApiError(400, "Company tags must be an array.");

        // Generate Slug & Check Duplicates
        const generatedSlug = title.toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]+/g, "");
        const existingProblem = await problemRepository.findDuplicateProblem(title, generatedSlug, session);
        if (existingProblem) {
            const field = existingProblem.title === title ? "title" : "slug";
            throw new ApiError(400, `A problem with this ${field} already exists.`);
        }

        // Create Problem Doc (Dynamically attaches the compiled code)
        const newProblem = problemRepository.newProblem({
            title, slug: generatedSlug, description, difficulty,
            tags: validatedTags, companyTags: validatedCompanyTags,
            signature, timeLimit: timeLimit || 2.0, memoryLimit: memoryLimit || 256000,
            starterCode, driverCode, solution: solution || "",
            isPremium: isPremium || false, isPublished: isPublished,
            originContest: originContest || null, testCases: []
        });
        await problemRepository.saveProblem(newProblem, session);

        // Create & Link TestCases
        const testCaseDocsData = testCasesData.map(tc => ({
            problem: newProblem._id, input: tc.input, expectedOutput: tc.expectedOutput, isSample: tc.isSample || false
        }));
        const createdTestCases = await problemRepository.insertTestCases(testCaseDocsData, session);
        
        newProblem.testCases = createdTestCases.map(tc => tc._id);
        await problemRepository.saveProblem(newProblem, session);

        createdProblem = newProblem;
    });

    session.endSession();
    return createdProblem;
};

// --- UPDATE PROBLEM DETAILS (Strict DSL Generation Mode) (Admin/Master Only)---
export const updateProblem = async (slug, data) => {
    const session = await problemRepository.startSession();
    let updatedProblem;
    let oldSlugToDelete = null;

    await session.withTransaction(async () => {
        const problem = await problemRepository.findProblemForUpdate(slug, session);
        if (!problem) throw new ApiError(404, "Problem not found");

        const { 
            title, description, difficulty, tags, companyTags, 
            signature, solution, 
            isPremium, isPublished, timeLimit, memoryLimit 
        } = data;

        //  Title/Slug Change & Duplication Check
        if (title && title !== problem.title) {
            const newSlug = title.toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]+/g, "");
            const existing = await problemRepository.findDuplicateSlug(newSlug, problem._id, session);
            if (existing) throw new ApiError(400, `Another problem exists with slug '${newSlug}'.`);
            
            oldSlugToDelete = problem.slug;
            problem.title = title;
            problem.slug = newSlug;
        }

        // Validate & Normalize Tags
        if (tags !== undefined) {
            if (!Array.isArray(tags)) throw new ApiError(400, "Problem tags must be an array.");
            const validatedTags = tags.map(tag => normalizeProblemTag(tag)).filter(tag => tag !== null);
            const invalidTags = validatedTags.filter(tag => !ALLOWED_PROBLEM_TAGS.includes(tag));
            if (invalidTags.length > 0) throw new ApiError(400, `Invalid problem tags: ${invalidTags.join(", ")}`);
            problem.tags = validatedTags;
        }

        // Validate & Normalize Company Tags
        if (companyTags !== undefined) {
            if (!Array.isArray(companyTags)) throw new ApiError(400, "Company tags must be an array.");
            const validatedCompanyTags = companyTags.map(tag => normalizeCompanyTag(tag)).filter(tag => tag !== null);
            const invalidCompanies = validatedCompanyTags.filter(tag => !ALLOWED_COMPANY_TAGS.includes(tag));
            if (invalidCompanies.length > 0) throw new ApiError(400, `Invalid company tags: ${invalidCompanies.join(", ")}`);
            problem.companyTags = validatedCompanyTags;
        }

        //  Auto-Regenerate Code if Signature is Passed
        if (signature && signature.functionName) {
            const { starterCode, driverCode } = generateProblemCodes(signature);
            problem.signature = signature;
            problem.starterCode = starterCode;
            problem.driverCode = driverCode;
        }

        // Update Other Fields
        if (description !== undefined) problem.description = description;
        if (difficulty !== undefined) problem.difficulty = difficulty;
        if (solution !== undefined) problem.solution = solution;
        if (isPremium !== undefined) problem.isPremium = Boolean(isPremium);
        if (isPublished !== undefined) problem.isPublished = Boolean(isPublished);
        if (timeLimit !== undefined) problem.timeLimit = timeLimit;
        if (memoryLimit !== undefined) problem.memoryLimit = memoryLimit;

        // Save Updates
        problem.updatedAt = new Date(); 
        await problemRepository.saveProblem(problem, session); 
        updatedProblem = problem;
        
    }); 

    session.endSession();

    // Redis Cache Cleanup 
    if (oldSlugToDelete) {
        await redisClient.del(`public:problem:v2:${oldSlugToDelete}`);
        await redisClient.del(`eval_data:${oldSlugToDelete}`);
        await redisClient.del(`samples:${oldSlugToDelete}`);
    }
    await redisClient.del(`public:problem:v2:${updatedProblem.slug}`);
    await redisClient.del(`eval_data:${updatedProblem.slug}`);
    await redisClient.del(`samples:${updatedProblem.slug}`);

    return updatedProblem;
};

// --- DELETE PROBLEM (Admin/Master Only) ---
export const deleteProblem = async (slug) => {

    // soft deletee
    // to achive o(1) complexity and save associated data deletion cost
    const problem = await problemRepository.softDeleteProblem(slug);

    if (!problem) throw new ApiError(404, "Problem not found");

    //  Clear all caches for the deleted problem
    await redisClient.del(`public:problem:v2:${slug}`);
    await redisClient.del(`eval_data:${slug}`);
    await redisClient.del(`samples:${slug}`);

    return null;
};

// ---  GET ALL TEST CASES FOR PROBLEM ---
export const getAllTestCasesForProblem = async (slug) => {
    
    // FIX: Changed 'false' to '{ $ne: true }' 
    const problem = await problemRepository.findProblemId(slug);
    if (!problem) throw new ApiError(404, "Problem not found.");

    const testCases = await problemRepository.findTestCases(problem._id); 

    return testCases;
};

// --- ADD TEST CASE (Atomic Concurrency Guard) ---
export const addTestCaseToProblem = async (slug, data) => {
    const { input, expectedOutput, isSample } = data;

    const problemInfo = await problemRepository.findTestCaseCapacity(slug);
    if (!problemInfo) throw new ApiError(404, "Problem not found");

    const newTestCase = problemRepository.newTestCase({ problem: problemInfo._id, input, expectedOutput, isSample });
    await problemRepository.saveTestCase(newTestCase);

    // Prevents race conditions where 2 requests pass the length check simultaneously
    const updatedProblem = await problemRepository.linkTestCaseWithinCapacity(problemInfo._id, newTestCase._id);

    if (!updatedProblem) {
        // If it failed, it means the array hit the limit mid-flight.
        // Clean up the orphaned testcase.
        await problemRepository.deleteTestCase(newTestCase._id);
        throw new ApiError(400, `Cannot exceed maximum test cases limit.`);
    }

    //  Clear the evaluation caches so workers fetch the new testcase
    await redisClient.del(`eval_data:${slug}`);
    await redisClient.del(`samples:${slug}`);

    return newTestCase;
};

// ---  DELETE TEST CASE FROM PROBLEM (Admin/Master Only) ---
export const deleteTestCaseFromProblem = async (testCaseId) => {
    const session = await problemRepository.startSession();

    let updatedProblem;

    await session.withTransaction(async () => {
        updatedProblem = await problemRepository.unlinkTestCase(testCaseId, session);

        if (!updatedProblem) throw new ApiError(404, "Test case not linked to any active problem");

        await problemRepository.deleteTestCaseInSession(testCaseId, session);
        
    }, txnOptions); 
    
    session.endSession();

    // Now this works perfectly!
    if (updatedProblem && updatedProblem.slug) {
        await redisClient.del(`eval_data:${updatedProblem.slug}`);
        await redisClient.del(`samples:${updatedProblem.slug}`);
    }

    return null;
};

// ---  GET SOLUTION (Contest Secured & Parallel I/O) ---
export const getProblemSolution = async (slug, userId, userRole) => {
    const isAdmin = userRole === "admin" || userRole === "master";

    const problem = await problemRepository.findProblemSolution(slug);
        
    if (!problem) throw new ApiError(404, "Problem not found");

    // CONTEST SECURITY GUARD: 
    if (!problem.isPublished && !isAdmin) {
        throw new ApiError(
            403, 
            "Strict Contest Mode: Solutions are hidden until the arena closes and the problem is published."
        );
    }

    const cacheKey = `solution_unlock:${userId}:${problem._id}`;
    
    const [isUnlocked, acceptedSubmission] = await Promise.all([
        redisClient.get(cacheKey),
        problemRepository.findAcceptedSubmission(problem._id, userId) 
    ]);

    if (isUnlocked === "1" || acceptedSubmission || isAdmin) {
        if (!isUnlocked && acceptedSubmission) {
            redisClient.set(cacheKey, "1", { ex: 86400 * 30 }); 
        }
        return { solution: problem.solution };
    }

    throw new ApiError(403, "You must successfully solve this problem to view the solution.");
};

// get unpublished problem during contest creation 
export const getUnpublishedProblems = async () => {
    // Only fetch problems that are NOT published and NOT deleted
    const availableProblems = await problemRepository.findUnpublishedProblems();

    return availableProblems;
};
