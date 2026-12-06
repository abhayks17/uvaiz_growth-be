import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import PupaOrganization from '../models/PupaOrganization.js';
import PupaEmployee from '../models/PupaEmployee.js';

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not set in be/.env');
  }
  return secret;
};

export const signAuthToken = (payload) => {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
};

export const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Authentication token required.' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ success: false, message: 'Authentication token required.' });
    }

    const decoded = jwt.verify(token, getJwtSecret());

    // Handle spectator organization session tokens
    if (decoded.role === 'spectator' && decoded.organizationId) {
      const org = await PupaOrganization.findById(decoded.organizationId).lean();
      if (!org || !org.spectatorAccess?.enabled) {
        return res.status(403).json({ success: false, message: 'Spectator access is disabled for this organisation.' });
      }
      req.user = {
        _id: null,
        id: null,
        role: 'spectator',
        isSpectator: true,
        organizationId: org._id,
        organizationName: org.name,
        name: `${org.name} Spectator`,
      };
      return next();
    }

    const userId = decoded.id || decoded._id;
    const user = await User.findById(userId).select('-password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'User account not found.' });
    }

    if (user.isDisabled) {
      return res.status(403).json({
        success: false,
        accountDisabled: true,
        message: 'Your account has been disabled.',
      });
    }

    // Reject legacy tokens without tv claim or tokens invalidated by logout/password change/disable
    const currentTv = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
    if (typeof decoded.tv !== 'number' || decoded.tv !== currentTv) {
      return res.status(401).json({
        success: false,
        tokenRevoked: true,
        message: 'Session has been invalidated. Please log in again.',
      });
    }

    // Ensure employee accounts still have an active profile
    if (user.role === 'employee') {
      const emp = await PupaEmployee.findOne({ userId: user._id }).select('active').lean();
      if (!emp || emp.active === false) {
        return res.status(401).json({
          success: false,
          message: 'Client profile is inactive or removed. Please contact your administrator.',
        });
      }
    }

    req.user = user;
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Session expired. Please log in again.' });
    }
    return res.status(401).json({ success: false, message: 'Invalid or expired authentication token.' });
  }
};

export const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Not authenticated.' });
    }

    if (allowedRoles.length > 0 && !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to access this resource.',
      });
    }

    return next();
  };
};
