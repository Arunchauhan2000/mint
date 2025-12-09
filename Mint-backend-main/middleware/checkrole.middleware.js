exports.checkRole = (...allowedRoles) => {
    return (req, res, next) => {
      if (!req.user || !allowedRoles.includes(req.user.role)) {
        return res.status(403).json({ message: "Access Denied!" });
      }
      next();
    };
  };

  exports.checkRoleMiddleware = (user, ...allowedRoles) => {
    if (!user || !user.role) {
      return false;
    }
    // Flatten the allowedRoles array in case it's nested
    const roles = allowedRoles.flat();
    if (!roles.includes(user.role)) {
      return false;
    }
    return true;
  };