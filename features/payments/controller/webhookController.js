import { processWebhook } from "../service/paymentService.js";

const responses = {
  invalidSignature: [400, "Invalid signature"],
  ignored: [200, "Ignored - Not Ranbhoomi"],
  missing: [200, "Transaction not found"],
  alreadyProcessed: [200, "Already processed"],
  rolledBack: [500, "Server Error - Rolled back"],
  processed: [200, "Webhook processed"],
};
export const razorpayWebhook = async (req, res) => {
  try {
    const result = await processWebhook({ rawBody: req.body, signature: req.headers["x-razorpay-signature"] });
    const [status, message] = responses[result];
    return res.status(status).send(message);
  } catch (error) {
    console.error("Webhook processing error:", error);
    return res.status(500).send("Internal Server Error");
  }
};
