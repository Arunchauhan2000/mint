const { Schema, model, Types } = require('mongoose');

const levelIncomeTransactionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true }, // The user who received the income
    sourceUserId: { type: Types.ObjectId, ref: 'User', required: true }, // The user who generated the ROI
    roiTransactionId: { type: Types.ObjectId, ref: 'InvestmentTransaction', required: true },
    amount: { type: Number, required: true },
    level: { type: Number, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

const LevelIncomeTransaction = model('LevelIncomeTransaction', levelIncomeTransactionSchema);

module.exports = { LevelIncomeTransaction };