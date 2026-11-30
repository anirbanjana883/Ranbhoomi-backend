import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { allowedOrigins as configuredOrigins } from "./config/env.js";

// Routes
import authRouter from "./features/auth/route.js";
import userRouter from "./features/users/route.js";
import communityRouter from "./features/community/route.js";
import adminRequestRouter from "./features/admin/route.js";
import problemRouter from "./features/problems/route.js";
import tagRouter from "./features/tags/route.js";
import submissionRouter from "./features/submissions/route.js";
import contestRouter from "./features/contests/route.js";
import contestSubmissionRouter from "./features/contests/submissionRoute.js";
import interviewRouter from "./features/interviews/route.js";
import commentRouter from "./features/comments/route.js";
import aiRouter from "./features/ai/route.js";
import paymentRouter from "./features/payments/route.js";
import { errorHandler } from "./middleware/errorHandler.js";
import roadmapAdminRouter from "./features/roadmap/adminRoute.js";
import roadmapRouter from "./features/roadmap/route.js";
import { razorpayWebhook } from "./features/payments/controller/webhookController.js";

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader("X-Request-ID", req.id);
    next();
});

app.get('/api/health', (req, res) => res.send('Backend is awake'));

// Webhook MUST be before express.json()
app.post("/api/payment/webhook", express.raw({ type: "application/json" }), razorpayWebhook);

app.use(express.json());
app.use(cookieParser());

// 1. Define Origins & Strip Trailing Slashes (Bulletproof safety)
const allowedOrigins = configuredOrigins();

// 2. The Invincible Custom CORS Middleware
app.use(cors({
    origin(origin, callback) {
        callback(null, !origin || allowedOrigins.includes(origin.replace(/\/$/, "")));
    },
    credentials: true,
    methods: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Origin", "X-Requested-With", "Content-Type", "Accept", "Authorization"],
    exposedHeaders: ["X-Request-ID"],
    optionsSuccessStatus: 200,
}));

// 3. Helmet Security
app.use(
    helmet({
        crossOriginResourcePolicy: { policy: "cross-origin" },
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                connectSrc: [
                    "'self'", 
                    ...allowedOrigins,         
                    "ws://localhost:5000",     
                    "wss://*.onrender.com"     
                ],
                imgSrc: ["'self'", "data:", "https://lh3.googleusercontent.com", "https://cdn-icons-png.flaticon.com"],
                scriptSrc: ["'self'", "'unsafe-inline'"],
            },
        },
    })
);

app.use((req, res, next) => {
    console.log(`[API] ${req.method} ${req.originalUrl} | Origin: ${req.headers.origin}`);
    next();
});

// --- ROUTES ---
app.use("/api/auth", authRouter);
app.use("/api/user", userRouter);
app.use("/api/admin", adminRequestRouter);
app.use("/api/problems", problemRouter);
app.use("/api/tags", tagRouter);
app.use("/api/submissions", submissionRouter);
app.use("/api/contests", contestRouter);
app.use("/api/contest-submissions", contestSubmissionRouter);
app.use("/api/interview", interviewRouter);
app.use('/api/comments', commentRouter);
app.use("/api/ai", aiRouter);
app.use("/api/payment", paymentRouter);
app.use("/api/community", communityRouter);
app.use("/api/admin/roadmap", roadmapAdminRouter);
app.use("/api/roadmap", roadmapRouter);

app.get("/", (req, res) => res.send("RANBHOOMI API Operational ⚔️"));

app.use(errorHandler);

export default app;
