const { Schema, model, Types } = require('mongoose');

const investmentRecordSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    principalAmount: { type: Number, required: true },
    investmentDate: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true },
    totalROIEarned: { type: Number, default: 0 },
    monthlyROIEarned: { type: Number, default: 0 },
    lastROIDate: { type: Date },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

const InvestmentRecord = model('InvestmentRecord', investmentRecordSchema);

module.exports = { InvestmentRecord };