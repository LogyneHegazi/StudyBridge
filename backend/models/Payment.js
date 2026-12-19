const mongoose = require('mongoose');

// One payment record per paid tutoring session.
// No card details are ever stored here: the student types their card on
// Stripe's own checkout page, and we only keep Stripe's reference ids.
const paymentSchema = new mongoose.Schema({
  // unique: a session can never get a second payment record
  sessionRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'SessionRequest', required: true, unique: true },
  // Reference both users so payments can be found from either side of a tutoring session.
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tutor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  // Amount in the smallest unit of the currency (piastres for EGP): 150 EGP = 15000
  amount: {
    type: Number,
    required: true,
    min: 1,
    validate: { validator: Number.isInteger, message: 'Amount must be a whole number of minor units' }
  },
  currency: { type: String, required: true, lowercase: true },
  provider: { type: String, enum: ['stripe'], default: 'stripe' },

  // Payment progress is separate from booking status. An accepted session can still be awaiting payment.
  status: {
    type: String,
    enum: ['Pending', 'Paid', 'RefundPending', 'Refunded', 'RefundFailed'],
    default: 'Pending'
  },

  // Stripe Checkout details for the current attempt
  attempt: { type: Number, default: 0 },
  checkoutSessionId: { type: String, default: null },
  checkoutUrl: { type: String, default: null },
  checkoutExpiresAt: { type: Date, default: null },

  // Filled in after Stripe confirms the payment
  paymentIntentId: { type: String, default: null },
  paidAt: { type: Date, default: null },

  // Filled in when the money is returned
  refundId: { type: String, default: null },
  refundReason: { type: String, default: '' },
  refundedAt: { type: Date, default: null },

  lastError: { type: String, default: '' }
}, { timestamps: true });

// Index the provider's checkout reference for lookups when Stripe reports a result.
paymentSchema.index({ checkoutSessionId: 1 }, { sparse: true });

module.exports = mongoose.model('Payment', paymentSchema);
