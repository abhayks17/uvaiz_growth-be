import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import PupaOrganization from '../models/PupaOrganization.js';
import { signAuthToken } from '../middleware/roleAuth.js';

export const login = async (req, res) => {
  try {
    const rawIdentifier = (req.body.email || req.body.identifier || '').toString().trim();
    const password = (req.body.password || '').toString();

    if (!rawIdentifier) {
      return res.status(400).json({ success: false, message: 'Email or access code is required.' });
    }

    // 1. Support Spectator Access Code login (e.g. SPEC-ORG-1234)
    const upperCode = rawIdentifier.toUpperCase();
    if (upperCode.startsWith('SPEC-')) {
      const org = await PupaOrganization.findOne({ 'spectatorAccess.code': upperCode }).lean();
      if (!org) {
        return res.status(401).json({ success: false, message: 'Invalid spectator access code.' });
      }
      if (!org.spectatorAccess?.enabled) {
        return res.status(403).json({ success: false, message: 'Spectator access is currently disabled for this organisation.' });
      }

      const token = signAuthToken({
        role: 'spectator',
        organizationId: org._id.toString(),
        isSpectator: true,
      });

      return res.json({
        success: true,
        token,
        user: {
          _id: null,
          name: `${org.name} Spectator`,
          email: upperCode,
          role: 'spectator',
          isSpectator: true,
          organizationId: org._id,
          organizationName: org.name,
        },
      });
    }

    // 2. Standard User login (admin, employee, faculty)
    if (!password) {
      return res.status(400).json({ success: false, message: 'Password is required.' });
    }

    const cleanEmail = rawIdentifier.toLowerCase();
    const user = await User.findOne({ email: cleanEmail });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (user.isDisabled) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been disabled. Please contact your administrator.',
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const token = signAuthToken({
      id: user._id.toString(),
      role: user.role,
      email: user.email,
    });

    return res.json({
      success: true,
      token,
      user: {
        _id: user._id,
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        role: user.role,
        avatar: user.avatar || '',
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, message: 'Authentication failed.' });
  }
};

export const getMe = async (req, res) => {
  return res.json({
    success: true,
    user: req.user,
  });
};

export const ensureDefaultAdmin = async () => {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();
  const adminName = (process.env.ADMIN_NAME || 'Pupa Admin').trim();

  if (!adminEmail || !adminPassword) {
    return;
  }

  const existing = await User.findOne({ email: adminEmail });
  if (existing) {
    let changed = false;
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      changed = true;
    }
    if (process.env.ADMIN_NAME && existing.name !== adminName) {
      existing.name = adminName;
      changed = true;
    }
    if (changed) {
      await existing.save();
      console.log(`Updated existing admin account ${adminEmail} (name: ${existing.name}).`);
    }
    return;
  }

  await User.create({
    name: adminName,
    email: adminEmail,
    password: adminPassword,
    role: 'admin',
  });
  console.log(`Seeded default admin account: ${adminEmail}`);
};
