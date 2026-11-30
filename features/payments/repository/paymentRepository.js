import Razorpay from "razorpay";
import mongoose from "mongoose";
import User from "../../users/model/userModel.js";
import Transaction from "../model/transactionModel.js";

const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
export const paymentRepository = {
  findUser: (userId) => User.findById(userId),
  createTransaction: (data) => Transaction.create(data),
  findTransaction: (orderId) => Transaction.findOne({ orderId }),
  createProviderOrder: (options) => razorpay.orders.create(options),
  async attachOrder(transaction, orderId) {
    transaction.orderId = orderId;
    await transaction.save();
  },
  async markVerifying(transaction, paymentId) {
    transaction.status = "Verifying";
    transaction.paymentId = paymentId;
    await transaction.save();
  },
  async activateSubscription(transaction, paymentId, expiryDate) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      await User.findByIdAndUpdate(transaction.userId, {
        subscriptionPlan: transaction.planType, subscriptionExpiresAt: expiryDate,
      }, { session });
      transaction.status = "Success";
      transaction.paymentId = paymentId;
      await transaction.save({ session });
      await session.commitTransaction();
      return true;
    } catch (error) {
      await session.abortTransaction();
      console.error("Webhook Transaction Failed", error);
      return false;
    } finally {
      session.endSession();
    }
  },
};
