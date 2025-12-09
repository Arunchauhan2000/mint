const { Schema, model, Types } = require('mongoose');

const fdRecordSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    principalAmount: { type: Number, required: true },
    investmentDate: { type: Date, required: true },
    maturityDate: { type: Date, required: true },
    isMatured: { type: Boolean, default: false },
    reference: { type: String, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

const FDRecord = model('FDRecord', fdRecordSchema);

module.exports = { FDRecord };