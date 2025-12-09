// const mongoose = require('mongoose');

// const connectDB = async () => {
//     try {
//         await mongoose.connect(process.env.DATABASE_URL);
//         console.log('MongoDB connected successfully');
//     } catch (error) {
//         console.error('MongoDB connection error:', error);
//         process.exit(1);
//     }
// };

// module.exports = connectDB;

const mongoose = require("mongoose");
const dns = require("dns");

// Set DNS servers to Google DNS for better SRV resolution (Windows fix)
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
  console.log("✅ DNS servers configured for better SRV resolution");
} catch (dnsError) {
  console.warn("⚠️  Could not set DNS servers, using system default");
}

// const { tradingNodeCron } = require("./levelIncome.calculation");

const connectDB = async () => {
  // Check if DATABASE_URL is set
  if (!process.env.DATABASE_URL) {
    console.error("❌ ERROR: DATABASE_URL environment variable is not set in .env file");
    console.error("   Please add DATABASE_URL to your .env file");
    process.exit(1);
  }

  const dbUrl = process.env.DATABASE_URL;
  
  // Mask password in URL for logging (security)
  const maskedUrl = dbUrl.replace(/(:\/\/[^:]+:)([^@]+)(@)/, '$1****$3');
  console.log(`🔌 Attempting to connect to MongoDB...`);
  console.log(`   Connection string: ${maskedUrl}`);
  
  // Extract cluster name for better error messages
  const urlMatch = dbUrl.match(/@([^/]+)/);
  const clusterHost = urlMatch ? urlMatch[1] : 'unknown';
  
  if (dbUrl.startsWith("mongodb+srv://")) {
    console.log(`   Cluster: ${clusterHost}`);
  }

  // Enhanced connection options with DNS resolution fixes
  const connectionOptions = {
    serverSelectionTimeoutMS: 30000, // 30 seconds
    socketTimeoutMS: 45000,
    connectTimeoutMS: 30000,
    retryWrites: true,
    w: 'majority',
    // Additional options for better connection stability
    maxPoolSize: 10,
    minPoolSize: 2,
    maxIdleTimeMS: 30000,
  };

  let retryCount = 0;
  const maxRetries = 5; // Increased retries for DNS issues

  // Helper function to test DNS resolution
  const testDnsResolution = async (hostname) => {
    return new Promise((resolve) => {
      dns.resolveSrv(`_mongodb._tcp.${hostname}`, (err, addresses) => {
        if (err) {
          console.warn(`   DNS SRV lookup failed: ${err.message}`);
          resolve(false);
        } else {
          console.log(`   ✅ DNS SRV resolved successfully (${addresses.length} records)`);
          resolve(true);
        }
      });
    });
  };

  while (retryCount < maxRetries) {
    try {
      // Test DNS resolution first if it's an SRV connection
      if (dbUrl.startsWith("mongodb+srv://")) {
        const hostname = clusterHost;
        console.log(`   Testing DNS resolution for: ${hostname}`);
        const dnsWorks = await testDnsResolution(hostname);
        
        if (!dnsWorks && retryCount === 0) {
          console.log(`   ⚠️  DNS resolution failed, but attempting connection anyway...`);
          console.log(`   (Sometimes connection works even if DNS test fails)`);
        }
      }

      // Attempt connection
      await mongoose.connect(dbUrl, connectionOptions);
      console.log("✅ MongoDB Connected Successfully");
      return;
    } catch (err) {
      retryCount++;
      
      // Check for specific error types
      const isDnsError = err.message?.includes("EREFUSED") || 
                        err.message?.includes("querySrv") || 
                        err.code === "EREFUSED" || 
                        err.message?.includes("getaddrinfo") ||
                        err.message?.includes("ENOTFOUND") ||
                        err.message?.includes("ETIMEDOUT");
      
      if (isDnsError) {
        console.error(`❌ MongoDB Connection Failed (Attempt ${retryCount}/${maxRetries})`);
        console.error(`   Error Code: ${err.code || 'EREFUSED'}`);
        console.error(`   Error: ${err.message}`);
        
        if (retryCount >= maxRetries) {
          console.error("");
          console.error("🔴 Connection cannot be established!");
          console.error(`   Cluster: ${clusterHost}`);
          console.error("");
          console.error("📋 DNS Resolution Troubleshooting:");
          console.error("");
          console.error("   1. Clear DNS Cache (Run as Administrator):");
          console.error("      Windows: ipconfig /flushdns");
          console.error("");
          console.error("   2. Check Firewall/Antivirus:");
          console.error("      - Temporarily disable firewall/antivirus");
          console.error("      - Allow Node.js through firewall");
          console.error("");
          console.error("   3. Try Alternative DNS:");
          console.error("      - Change system DNS to 8.8.8.8 and 8.8.4.4");
          console.error("      - Or use 1.1.1.1 (Cloudflare)");
          console.error("");
          console.error("   4. Network Issues:");
          console.error("      - Restart your router/modem");
          console.error("      - Try a different network (mobile hotspot)");
          console.error("");
          console.error("   5. MongoDB Atlas:");
          console.error("      - Verify Network Access allows your IP (0.0.0.0/0 for testing)");
          console.error("      - Check if cluster is paused");
          console.error("");
          console.error("   6. If Compass works but Node.js doesn't:");
          console.error("      - This is a Node.js DNS resolution issue");
          console.error("      - Try running: npm install -g node-dns");
          console.error("");
          process.exit(1);
        } else {
          const waitTime = retryCount * 2; // Exponential backoff: 2s, 4s, 6s, 8s, 10s
          console.log(`   ⏳ Retrying in ${waitTime} seconds...`);
          console.log(`   💡 Tip: Try clearing DNS cache: ipconfig /flushdns`);
          await new Promise(resolve => setTimeout(resolve, waitTime * 1000));
        }
      } else if (err.message?.includes("authentication failed") || err.message?.includes("bad auth")) {
        console.error(`❌ MongoDB Authentication Error:`);
        console.error(`   Error: ${err.message}`);
        console.error("⚠️  Please check your username and password in DATABASE_URL");
        process.exit(1);
      } else {
        console.error(`❌ MongoDB Connection Error (Attempt ${retryCount}/${maxRetries}):`);
        console.error(`   Error: ${err.message}`);
        console.error(`   Error Code: ${err.code || 'Unknown'}`);
        
        if (retryCount < maxRetries) {
          const waitTime = retryCount * 2;
          console.log(`   ⏳ Retrying in ${waitTime} seconds...`);
          await new Promise(resolve => setTimeout(resolve, waitTime * 1000));
        } else {
          console.error("❌ Failed to connect after multiple attempts");
          process.exit(1);
        }
      }
    }
  }
};

module.exports = connectDB;

