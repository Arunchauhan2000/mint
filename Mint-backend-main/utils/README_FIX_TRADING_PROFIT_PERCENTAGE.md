# Fix Trading Profit Percentage Script

## Purpose
This script updates all Trading Profit Income records created on **15/11/2025** that have percentage **0.26%** to **1%**.

## What It Does
1. Finds all `CommissionIncome` records with:
   - Type: "Trading Profit Income"
   - Percentage: 0.26
   - Created date: 15/11/2025 (November 15, 2025)
   - Status: "Completed"

2. For each record:
   - Updates percentage from 0.26% to 1%
   - Recalculates income amount: `(investment * 1) / 100`
   - Updates the commission income record
   - Adjusts user's total income and current income in IncomeModel

## How to Run

### Option 1: Direct Node Execution
```bash
cd Xpeo-backend-main
node utils/fixTradingProfitPercentage.js
```

### Option 2: Using npm script (if added to package.json)
```bash
npm run fix-trading-profit-percentage
```

## Expected Output
```
🚀 Starting Trading Profit Percentage Fix Script...

✅ Connected to database

📅 Target Date: 15/11/2025
   From: 2025-11-15T00:00:00.000Z
   To: 2025-11-15T23:59:59.999Z

📊 Found X Trading Profit records with 0.26% on 15/11/25

📝 Processing Record: XPEO-TD-XXXXX
   User: 12345678 (username)
   Investment: $100
   Old: 0.26% = $0.26
   New: 1% = $1.00
   Difference: $0.74
   ✅ Updated income details for user 12345678
   ✅ Record XPEO-TD-XXXXX updated successfully

================================================================================
📊 SUMMARY
================================================================================
Total records found: X
Successfully updated: X
Failed: 0
Total income difference: $X.XX

✅ Script completed!
✅ Disconnected from database
```

## Important Notes

1. **Date Format**: The script targets November 15, 2025 (15/11/2025)
2. **Percentage Check**: Only updates records with exactly 0.26% percentage
3. **Income Recalculation**: New income = (investment * 1) / 100
4. **Income Adjustment**: User's totalIncome and currentIncome are adjusted accordingly
5. **Safety**: Only updates records with status "Completed"

## Verification

After running the script, verify:
1. Check CommissionIncome records for 15/11/25 - all should have percentage = 1
2. Check user income totals - should reflect the corrected amounts
3. Verify no records with 0.26% remain for that date

## Rollback

If you need to rollback:
- The script doesn't create backups automatically
- You may need to manually restore from database backup if available
- Or create a reverse script to change 1% back to 0.26%



