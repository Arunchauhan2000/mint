const { IncomeModel } = require("../models/income.model");
const { UserModel } = require("../models/user.model");
const { encryptData, decryptData } = require("../utils/encrypt.data");
const { generate8DigitNumber } = require("../utils/generator.uniqueid");
const { getToken } = require("../utils/token.generator");

// Helper function to safely convert to string
const safeToString = (value) => {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value.toString && typeof value.toString === 'function') {
    return value.toString();
  }
  return String(value);
};

async function addToSponsorTeam(userId, sponsorId) {
  try {
    // Find the new user by userId
    const user = await UserModel.findById(userId);
    if (!user) {
      throw new Error("User not found.");
    }

    // Start with the first sponsor
    let sponsor = await UserModel.findById(sponsorId);
    if (!sponsor) {
      throw new Error("Sponsor not found.");
    }

    // Iterate through the sponsors and update the team count for each one
    while (sponsor !== null) {
      // Add user to sponsor's total team count
      sponsor.totalTeam += 1;
      
      // Add the user to the sponsor's team list (if not already present)
      if (!sponsor.teamMembers.includes(userId)) {
        sponsor.teamMembers.push(userId);
      }
      
      await sponsor.save();

      // Move to the next sponsor (sponsor of the current sponsor)
      sponsor = sponsor.sponsor ? await UserModel.findById(sponsor.sponsor) : null;
    }

    console.log(`✅ Successfully added user ${userId} to sponsor's team hierarchy.`);
    
  } catch (error) {
    console.error("❌ Error adding user to sponsor team:", error.message);
    console.error("   Stack:", error.stack);
    throw error; // Re-throw to allow caller to handle
  }
}


exports.WalletRegister = async (req, res) => {
  const { walletAddress, referral, username, email, countryCode, country, mobile, password } = req.body;

  try {
    if (!walletAddress || !username || !email || !mobile || !password)
      return res.status(400).json({
        success: false,
        message: "Wallet address, email, mobile & username required.",
      });

    // 🔍 Check if wallet or email/mobile already exists
    let user = await UserModel.findOne({ account: walletAddress });
    if (user)
      return res.status(400).json({
        success: true,
        message: "Your account already exists.",
      });

    let userFind = await UserModel.findOne({ $or: [{ email }, { mobile }] });
    if (userFind)
      return res.status(400).json({
        success: true,
        message: "Email & Mobile already exists.",
      });

    // 🆔 Generate unique 8-digit number for profile ID (same as referral code)
    // Helper function to generate unique 8-digit ID with retry logic
    const generateUniqueUserId = async () => {
      let generatedId;
      let exists = true;
      let attempts = 0;
      const maxAttempts = 10;
      
      while (exists && attempts < maxAttempts) {
        generatedId = generate8DigitNumber();
        // Check if ID exists in either id or referralLink fields
        const existingUser = await UserModel.findOne({ 
          $or: [{ id: generatedId }, { referralLink: generatedId }] 
        });
        exists = !!existingUser;
        attempts++;
      }
      
      if (exists) {
        throw new Error("Failed to generate unique user ID after multiple attempts");
      }
      
      return generatedId;
    };

    // Generate unique 8-digit ID (same for both profile ID and referral code)
    const id = await generateUniqueUserId();
    const newReferralid = id; // Referral code is same as profile ID

    const hashPassword = password ? await encryptData(password) : null;

    // 🧩 Handle referral (optional) - Must be done after ID generation to prevent self-referral
    let sponsorFind = null;
    if (referral) {
      // Trim and validate referral code
      const referralCode = referral.trim();
      
      if (!referralCode || referralCode.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid referral code.",
        });
      }
      
      // Try to find sponsor by referralLink first, then by id (since referral code can be either)
      sponsorFind = await UserModel.findOne({ 
        $or: [
          { referralLink: referralCode },
          { id: referralCode }
        ]
      });
      
      if (!sponsorFind) {
        console.error(`❌ Referral code not found: ${referralCode}`);
        return res.status(400).json({
          success: false,
          message: "Referral user not exists.",
        });
      }
      
      // Prevent self-referral (user cannot refer themselves)
      // This will be checked after user ID is generated, but good to validate sponsor exists
      
      console.log(`✅ Sponsor found for referral ${referralCode}: ${sponsorFind.id} (${sponsorFind.username || 'N/A'})`);
      
      // Prevent self-referral (user cannot refer themselves with their own ID)
      if (sponsorFind.id === id || sponsorFind.referralLink === id) {
        console.error(`❌ Self-referral detected: User ID ${id} matches sponsor ${sponsorFind.id}`);
        return res.status(400).json({
          success: false,
          message: "You cannot use your own referral code.",
        });
      }
    }

    // 🆕 Create new user (with or without referral)
    const newUser = new UserModel({
      id,
      username,
      email,
      mobile,
      countryCode,
      country,
      account: walletAddress,
      password: hashPassword,
      referralLink: newReferralid,
      ...(sponsorFind && { sponsor: sponsorFind._id }), // Only set sponsor if referral provided
    });

    const newIncomes = new IncomeModel({ user: newUser._id });
    newUser.incomeDetails = newIncomes._id;

    const token = await getToken(newUser);
    newUser.token.token = token;
    newUser.active.isVerified = true;
    newUser.active.isActive = false; // User will be active only after first deposit

    await newIncomes.save();
    await newUser.save();

    // 🧩 Update sponsor relationships only if referral was provided
    if (sponsorFind) {
      try {
        // Reload sponsor to get latest data
        const freshSponsor = await UserModel.findById(sponsorFind._id);
        if (!freshSponsor) {
          throw new Error("Sponsor not found when updating relationships");
        }

        // Step 1: Add user to sponsor's partners array (if not already present)
        const newUserIdStr = safeToString(newUser._id);
        const isInPartners = freshSponsor.partners && freshSponsor.partners.some(
          p => p && safeToString(p) === newUserIdStr
        );
        
        if (!isInPartners) {
          freshSponsor.partners.push(newUser._id);
          await freshSponsor.save();
          console.log(`✅ Added user ${newUser.id} to sponsor ${freshSponsor.id}'s partners`);
        } else {
          console.log(`ℹ️  User ${newUser.id} already in sponsor ${freshSponsor.id}'s partners`);
        }
        
        // Step 2: Update team hierarchy
        await addToSponsorTeam(newUser._id, freshSponsor._id);
        
        // Step 3: Verify the relationship was created successfully
        const verifyUser = await UserModel.findById(newUser._id);
        const verifySponsor = await UserModel.findById(freshSponsor._id);
        
        if (!verifyUser || !verifySponsor) {
          throw new Error("Failed to verify user or sponsor");
        }
        
        const userSponsorId = safeToString(verifyUser.sponsor);
        const expectedSponsorId = safeToString(freshSponsor._id);
        
        if (!userSponsorId || userSponsorId !== expectedSponsorId) {
          console.error(`❌ CRITICAL: Sponsor relationship verification failed for user ${newUser.id}`);
          // Retry setting sponsor
          verifyUser.sponsor = freshSponsor._id;
          await verifyUser.save();
          console.log(`✅ Retry: Sponsor relationship set again for user ${newUser.id}`);
        }
        
        const verifyInPartners = verifySponsor.partners && verifySponsor.partners.some(
          p => p && safeToString(p) === newUserIdStr
        );
        
        if (!verifyInPartners) {
          console.error(`❌ CRITICAL: User not in sponsor's partners after update for user ${newUser.id}`);
          // Retry adding to partners
          verifySponsor.partners.push(newUser._id);
          await verifySponsor.save();
          console.log(`✅ Retry: User added to sponsor's partners again for user ${newUser.id}`);
        }
        
        console.log(`✅ Sponsor relationship verified successfully for user ${newUser.id}`);
      } catch (error) {
        console.error(`❌ Error updating sponsor relationships:`, error.message);
        console.error(`   Stack:`, error.stack);
        
        // Critical: Try to fix the relationship one more time
        try {
          const retryUser = await UserModel.findById(newUser._id);
          const retrySponsor = await UserModel.findById(sponsorFind._id);
          
          if (retryUser && retrySponsor) {
            // Ensure sponsor is set
            const retryUserSponsorId = safeToString(retryUser.sponsor);
            const retrySponsorId = safeToString(retrySponsor._id);
            
            if (!retryUserSponsorId || retryUserSponsorId !== retrySponsorId) {
              retryUser.sponsor = retrySponsor._id;
              await retryUser.save();
              console.log(`✅ Retry: Sponsor set for user ${newUser.id}`);
            }
            
            // Ensure user is in partners
            const retryNewUserIdStr = safeToString(newUser._id);
            const isInPartners = retrySponsor.partners && retrySponsor.partners.some(
              p => p && safeToString(p) === retryNewUserIdStr
            );
            if (!isInPartners) {
              retrySponsor.partners.push(newUser._id);
              await retrySponsor.save();
              console.log(`✅ Retry: User added to sponsor's partners for user ${newUser.id}`);
            }
          }
        } catch (retryError) {
          console.error(`❌ Retry also failed:`, retryError.message);
          // Log but don't fail registration - user can still be created
        }
      }
    }

    res.cookie("ymk", token, {
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      path: "/",
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    // Populate sponsor data before sending response
    const userWithSponsor = await UserModel.findById(newUser._id)
      .populate({ 
        path: "sponsor", 
        select: "id username email -_id" 
      });

    // Final verification: Ensure sponsor relationship is correct in response
    if (sponsorFind && userWithSponsor) {
      const responseSponsorId = userWithSponsor.sponsor && userWithSponsor.sponsor._id ? 
        safeToString(userWithSponsor.sponsor._id) : 
        null;
      const expectedSponsorId = safeToString(sponsorFind._id);
      
      if (!responseSponsorId || responseSponsorId !== expectedSponsorId) {
        console.error(`⚠️  WARNING: Sponsor mismatch in response for user ${newUser.id}`);
        // Try one final fix
        userWithSponsor.sponsor = sponsorFind._id;
        await userWithSponsor.save();
        // Re-populate
        const fixedUser = await UserModel.findById(newUser._id)
          .populate({ 
            path: "sponsor", 
            select: "id username email -_id" 
          });
        return res.status(200).json({
          success: true,
          message: "Connect to wallet successfully.",
          token,
          data: fixedUser,
          role: newUser.role,
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "Connect to wallet successfully.",
      token,
      data: userWithSponsor,
      role: newUser.role,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({ success: false, message: error.message });
  }
};


exports.WalletLogin = async (req, res) => {
    try {
        const { walletAddress, email, password } = req.body;
        if (email) {
            if (!password) return res.status(400).json({ success: false, message: 'Password is required.' });
            let user = await UserModel.findOne({ '$or': [{ email }, { id: email }] })
              .populate('incomeDetails')
              .populate({ 
                path: "sponsor", 
                select: "id username email -_id" 
              });
            if (!user) return res.status(400).json({ success: false, message: 'Please Register your account.' });
            const comparePassword = await decryptData(user.password);
            if (comparePassword != password) return res.status(500).json({ success: false, message: "Invalid password." });
            if (user.active.isBlocked) return res.status(400).json({ success: false, message: 'Your account has been blocked. Please contact the admin.' });
            const token = await getToken(user);
            user.token.token = token;
            await user.save();
            res.cookie('ymk', token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: 30 * 24 * 60 * 60 * 1000});
            return res.status(200).json({ success: true, message: "Email login successful.", token, data: user, role: user.role });
        } else if (walletAddress) {
            let user = await UserModel.findOne({account: RegExp(`${walletAddress}`, 'i')})
              .populate('incomeDetails')
              .populate({ 
                path: "sponsor", 
                select: "id username email -_id" 
              });
            if (!user) return res.status(400).json({ success: false, message: 'Please Register your account.' });
            if (user.active.isBlocked) return res.status(400).json({ success: false, message: 'Your account has been blocked. Please contact the admin.' });
            const token = await getToken(user);
            user.token.token = token;
            await user.save();
            res.cookie('ymk', token, { httpOnly: true, secure: true,sameSite: 'Strict', path: '/', maxAge: 30 * 24 * 60 * 60 * 1000});
            return res.status(200).json({ success: true, message: "Wallet login successful.", token, data: user, role: user.role });
        }else{
            return res.status(400).json({ success: false, message: 'Wallet Address or Email with Password are required.' });
        }
    } catch (error) {
        console.log(error)
        res.status(500).json({ success: false, message: error.message });
    }
}
// exports.WalletLogin = async (req, res) => {
//     try {
//         const { walletAddress,email,password } = req.body;
//         if (!walletAddress || !password) return res.status(400).json({ success: false, message: 'Wallet address is required.' });
//         let user = await UserModel.findOne({ account: walletAddress });
//         if (!user) return res.status(400).json({ success: false, message: 'Please Register your account.' });
//         if (user.active.isBlocked) return res.status(400).json({ success: false, message: 'Your account has been blocked. Please contact the admin.' });
//         const token = await getToken(user);
//         user.token.token = token;
//         await user.save();
//         res.cookie('ymk', token, {
//             httpOnly: true,
//             secure: true,
//             sameSite: 'Strict',
//             path: '/',
//             maxAge: 30 * 24 * 60 * 60 * 1000
//         });
//         return res.status(200).json({ success: true, message: "Connect to wallet login successfully.", token, data: user, role: user.role });
//     } catch (error) {
//         console.log(error)
//         res.status(500).json({ success: false, message: error.message });
//     }
// }
