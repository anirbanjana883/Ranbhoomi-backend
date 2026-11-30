import { ApiError } from "../utils/ApiError.js";
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = Number(err.statusCode || err.status || 500);
  let message = err.message || "Internal server error";
  if (err.name === "CastError" || err.name === "ValidationError" || err.type === "entity.parse.failed") {
    status = 400; message = "Invalid request data";
  }
  if (err.code === 11000) { status = 409; message = "This record already exists"; }
  if (err.code === "LIMIT_FILE_SIZE") { status = 413; message = "Image must be smaller than 5 MB"; }
  if (status < 400 || status > 599) status = 500;
  if (status >= 500) {
    console.error(JSON.stringify({ level: "error", requestId: req.id, message: err.message }));
    if (!(err instanceof ApiError) || process.env.NODE_ENV === "production") message = "The service is temporarily unavailable. Please try again";
  }
  res.status(status).json({
    success: false, message, requestId: req.id,
    ...(process.env.NODE_ENV === "development" && { stack: err.stack }),
  });
}

