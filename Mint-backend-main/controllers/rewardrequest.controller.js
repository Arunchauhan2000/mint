const { CommissionIncome } = require("../models/commission.model");
const { IncomeModel } = require("../models/income.model");
const { RewardModel } = require("../models/reward.model");

exports.RewardRequest = async (req,res)=>{
    try {
        const {id} = req.params;
        if(!id) return res.status(500).json({success:false,message:"ID & status are required."});
        const reward = await CommissionIncome.findOne({reward:id,user:req.user._id});
        if(!reward) return res.status(500).json({success:false,message:"Reward not found."});
        
        // Check if reward is cancelled or already completed/rejected
        if(reward.status === 'Cancelled' || reward.rewardPaid === 'Rejected') {
            return res.status(400).json({success:false,message:"This reward has been cancelled or rejected."});
        }
        
        if(reward.rewardPaid === 'Completed') {
            return res.status(400).json({success:false,message:"This reward has already been completed."});
        }
        
        reward.rewardPaid = 'Processing';
        await reward.save();
        return res.status(200).json({success:true,data:reward,message:"Reward Commission required."});
    } catch (error) {
        console.log(error);
        res.status(500).json({success:false,message:error.message})
    }
};
exports.RewardRequestHistory = async (req,res)=>{
    try {
        const history = await CommissionIncome.find({rewardPaid:"Processing"}).populate({path:"reward",select:'-users'});
        return res.status(200).json({success:true,data:history,message:"Reward Commission finds."});
    } catch (error) {
        console.log(error);
        res.status(500).json({success:false,message:error.message})
    }
};

exports.RewardRequestAllHistory = async (req,res)=>{
    try {
        const history = await CommissionIncome.find({rewardPaid: { $nin: ['Processing', 'Pending', 'Not Applied'] },type:"Rank Reward"}).populate({path:"reward",select:'-users'});
        return res.status(200).json({success:true,data:history,message:"Reward Commission finds."});
    } catch (error) {
        console.log(error);
        res.status(500).json({success:false,message:error.message})
    }
};

exports.RewardRequestAccepted = async (req,res)=>{
    try {
        const {status, amount, week} = req.body; // week parameter for weekly distribution
        const {id} = req.params;
        if(!status || !id) return res.status(500).json({success:false,message:"ID & status are required."});
        const reward = await CommissionIncome.findById(id);
        if(!reward) return res.status(500).json({success:false,message:"Reward not found."});
        const incomeDetails = await IncomeModel.findOne({user:reward.user});
        if(!incomeDetails) return res.status(500).json({success:false,message:"Income Details not found."});
        
        if((status == 'Completed') && amount){
            // If week is provided, it's a weekly payment
            if (week && reward.weeklyDistribution && reward.weeklyDistribution.length > 0) {
                const weekIndex = reward.weeklyDistribution.findIndex(w => w.week === week && w.status === 'Pending');
                if (weekIndex !== -1) {
                    reward.weeklyDistribution[weekIndex].status = 'Paid';
                    reward.weeklyDistribution[weekIndex].paidDate = new Date();
                    reward.weeklyDistribution[weekIndex].amount = amount;
                    reward.currentWeek = Math.max(reward.currentWeek, week);
                    
                    // Check if all weeks are paid
                    const allWeeksPaid = reward.weeklyDistribution.every(w => w.status === 'Paid');
                    if (allWeeksPaid) {
                        reward.rewardPaid = 'Completed';
                    }
                }
            }
            
            // Update income
            incomeDetails.rankRewardIncome.income += amount;
            incomeDetails.income.totalIncome += amount;
            incomeDetails.income.currentIncome += amount;
            reward.income += amount;
        } else if (status === 'Rejected') {
            reward.rewardPaid = status;
        }
        
        await incomeDetails.save();
        await reward.save();
        return res.status(200).json({success:true,data:reward,message:"Reward Commission processed."});
    } catch (error) {
        console.log(error);
        res.status(500).json({success:false,message:error.message})
    }
}