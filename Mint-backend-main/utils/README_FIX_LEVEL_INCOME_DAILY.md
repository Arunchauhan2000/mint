# Fix Level Income to Daily Trading Profit Script

## Purpose
यह script सभी existing Level Income records को fix करती है और उन्हें **Daily Trading Profit** based calculation के according update करती है।

## Problem
पहले Level Income **Total Cumulative Trading Profit** पर calculate हो रहा था, लेकिन अब यह **Daily Trading Profit** पर calculate होना चाहिए।

## What It Does
1. सभी existing Level Income records को fetch करती है
2. हर record के लिए:
   - उस date का Daily Trading Profit निकालती है
   - Level Income को Daily Trading Profit के based पर recalculate करती है
   - Old cumulative based records को delete करती है
   - New daily based record create करती है
   - Income details को properly update करती है
3. Batch processing में run होती है (10 records per batch)
4. Proper logging दिखाती है

## How to Run

### Option 1: Direct Node Execution
```bash
cd Xpeo-backend-main
node utils/fixLevelIncomeToDaily.js
```

### Option 2: Using npm script (if added to package.json)
```bash
npm run fix-level-income-daily
```

## Expected Output
```
🚀 Starting Level Income Fix Script (Daily Trading Profit Based)...

✅ Connected to database

📊 Fetching all Level Income records...
✅ Found 1500 Level Income records

📋 Found 500 unique user-fromUser-level-date combinations to process

================================================================================
🔄 Processing Level Income Records...
================================================================================

📦 Batch 1/50 (10 records)...
   ✅ [1/500] user123 (Level 1 from user456):
      Updated - Daily Trading Profit: $100.00
      Old Income: $500.00 → New Income: $20.00
      Difference: $-480.00
   ✅ [2/500] user789 (Level 2 from user123):
      Created - Daily Trading Profit: $200.00
      Old Income: $0.00 → New Income: $30.00
      Difference: $30.00
   ⏭️  [3/500] user456 (Level 3 from user789): Skipped - No daily trading profit on this date
   ✅ [4/500] user111 (Level 1 from user222): No change needed (Expected: $25.00)
   ✅ Batch 1 completed

📦 Batch 2/50 (10 records)...
...

================================================================================
📊 FINAL SUMMARY
================================================================================
Total records to process: 500
✅ Successfully processed: 450
   - Fixed/Updated: 400
   - No change needed: 50
⏭️  Skipped: 30
❌ Errors: 20

✅ Script completed successfully!
✅ Disconnected from database
```

## Important Notes

1. **Batch Processing**: Script 10 records per batch में process करती है
2. **Transaction Safety**: हर fix transaction में होती है (all or nothing)
3. **5X Limit Check**: Script 5x overall income limit को respect करती है
4. **Date Handling**: हर record का date properly handle होता है (IST timezone)
5. **No Duplicates**: Old records delete होने के बाद new records create होते हैं

## What Gets Fixed

- ✅ Old cumulative based Level Income records
- ✅ Income details (totalIncome, currentIncome, levelIncome.income)
- ✅ Level Income history
- ✅ Record amounts और percentages
- ✅ Date timestamps

## Safety Features

- ✅ Transaction-based updates (rollback on error)
- ✅ 5X limit check before distribution
- ✅ Proper error handling और logging
- ✅ Batch processing to avoid memory issues
- ✅ Skips records that don't need changes

## Troubleshooting

अगर script में errors आएं:
1. Check database connection
2. Verify MONGO_URI in .env file
3. Check user और fromUser records exist
4. Verify Trading Profit records exist for target dates



