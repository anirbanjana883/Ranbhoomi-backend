import crypto from "crypto";
import { PLANS } from "../../../config/plans.js";
import { paymentRepository as repository } from "../repository/paymentRepository.js";

export class PaymentError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export async function createOrder({ userId, planType }) {
  if (!PLANS[planType] || planType === "Free") throw new PaymentError("INVALID_PLAN", "Invalid plan selected");
  const user = await repository.findUser(userId);
  if (!user) throw new PaymentError("USER_NOT_FOUND", "User not found");
  if (user.subscriptionPlan === planType && user.subscriptionExpiresAt > new Date()) {
    throw new PaymentError("ACTIVE_SUBSCRIPTION", `You already have an active ${planType} subscription`);
  }
  const plan = PLANS[planType];
  const transaction = await repository.createTransaction({ userId, planType, amount: plan.price, status: "Pending" });
  const order = await repository.createProviderOrder({
    amount: plan.price * 100, currency: "INR", receipt: transaction._id.toString(),
    notes: { project: "Ranbhoomi", planType, userId },
  });
  await repository.attachOrder(transaction, order.id);
  return { orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID };
}
export async function verifyPayment({ orderId, paymentId, signature }) {
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(orderId + "|" + paymentId).digest("hex");
  if (expected !== signature) throw new PaymentError("INVALID_SIGNATURE", "Payment verification failed. Invalid Signature.");
  const transaction = await repository.findTransaction(orderId);
  if (!transaction) throw new PaymentError("TRANSACTION_NOT_FOUND", "Transaction not found");
  if (transaction.status === "Pending") await repository.markVerifying(transaction, paymentId);
}
export async function processWebhook({ rawBody, signature }) {
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest("hex");
  if (expected !== signature) {
    console.error("Webhook Signature Mismatch!");
    return "invalidSignature";
  }
  const payload = JSON.parse(rawBody.toString());
  if (payload.event === "payment.captured") {
    const payment = payload.payload.payment.entity;
    if (payment.notes?.project !== "Ranbhoomi") return "ignored";
    const transaction = await repository.findTransaction(payment.order_id);
    if (!transaction) return "missing";
    if (transaction.status === "Success") return "alreadyProcessed";
    const expiryDate = new Date();
    expiryDate.setDate(expiryDate.getDate() + 30);
    if (!await repository.activateSubscription(transaction, payment.id, expiryDate)) return "rolledBack";
    console.log(`Webhook successfully upgraded user: ${transaction.userId}`);
  }
  return "processed";
}
