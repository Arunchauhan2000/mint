const crypto = require('crypto');

exports.generatorUniqueId = ({name,start,end}) => {
    const randomId = crypto.randomInt(start || 100000, end || 999999).toString(); // Generate a random string
    return `${name || 'XPEO'}${randomId}`;
};

exports.generateCustomId = ({prefix = 'XPEO', min = 8, max = 9}) => {
    const length = Math.floor(Math.random() * (max - min + 1)) + min;
    let randomDigits = '';
    for (let i = 0; i < length; i++) {
      randomDigits += Math.floor(Math.random() * 10); // 0-9
    }
    return prefix + randomDigits;
  }

/**
 * Generates an 8-digit number starting with "55" followed by 6 random digits
 * Format: 55XXXXXX (where XXXXXX are 6 random digits)
 * @returns {string} 8-digit number string (55000000 to 55999999)
 */
exports.generate8DigitNumber = () => {
  // Generate 6 random digits (000000 to 999999)
  const randomDigits = crypto.randomInt(0, 999999).toString().padStart(6, '0');
  // Return "55" + 6 random digits = 8 digits total
  return "55" + randomDigits;
}
  
