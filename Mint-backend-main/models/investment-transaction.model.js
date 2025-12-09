const { Schema, model, Types } = require('mongoose');

const investmentTransactionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true },
    type: { type: String, enum: ['roi', 'level'], required: true },
    reference: { type: String, required: true }, // For ROI, this is investment._id
    description: { type: String },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

const InvestmentTransaction = model('InvestmentTransaction', investmentTransactionSchema);

module.exports = { InvestmentTransaction };