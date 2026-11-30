import * as service from "../service/paymentService.js";
import { ApiError } from "../../../utils/ApiError.js";
import { ApiResponse } from "../../../utils/ApiResponse.js";
import { asyncHandler } from "../../../utils/asyncHandler.js";

const statuses = { INVALID_PLAN: 400, USER_NOT_FOUND: 404, ACTIVE_SUBSCRIPTION: 400, INVALID_SIGNATURE: 400, TRANSACTION_NOT_FOUND: 404 };
async function execute(useCase) {
  try { return await useCase(); }
  catch (error) {
    if (error instanceof service.PaymentError) throw new ApiError(statuses[error.code], error.message);
    throw error;
  }
}
export const createOrder = asyncHandler(async (req, res) => {
  const data = await execute(() => service.createOrder({ userId: req.userId, planType: req.body.planType }));
  return res.status(200).json(new ApiResponse(200, data, "Order created successfully"));
});
export const verifyPayment = asyncHandler(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  await execute(() => service.verifyPayment({ orderId: razorpay_order_id, paymentId: razorpay_payment_id, signature: razorpay_signature }));
  return res.status(200).json(new ApiResponse(200, {}, "Payment acknowledged. Activating your subscription..."));
});
