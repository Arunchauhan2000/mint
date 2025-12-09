const jwt = require('jsonwebtoken');
const {PASSWORD_SECRET} = process.env;
exports.getHashPassword = function (password) {
    return jwt.sign({ password }, PASSWORD_SECRET, { expiresIn: '2y' });
};

exports.getComparePassword = async function (user,password) {
    try {
        const decode = await jwt.verify(user.password, PASSWORD_SECRET);
        return decode.password == password;
    } catch (err) {
        return null;
    }
};