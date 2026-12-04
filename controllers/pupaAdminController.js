import mongoose from 'mongoose';
import PupaOrganization from '../models/PupaOrganization.js';
import PupaEmployee from '../models/PupaEmployee.js';
import PupaEvaluationConfig from '../models/PupaEvaluationConfig.js';
import PupaEvaluationSubmission from '../models/PupaEvaluationSubmission.js';
import PupaSubGroup from '../models/PupaSubGroup.js';
import User from '../models/User.js';
import bcrypt from 'bcryptjs';
import * as XLSX from 'xlsx';

// --- Organizations ---

export const createOrganization = async (req, res) => {
  try {
    const { name, code, industry, organizationType, contactPerson, logo, programStartDate, tierStartDates } = req.body;
    if (!name || !code) {
      return res.status(400).json({ success: false, message: 'Name and Code are required' });
    }

    const existing = await PupaOrganization.findOne({ code: code.trim().toUpperCase() });
    if (existing) {
      return res.status(400).json({ success: false, message: `Organization code "${code}" already exists` });
    }

    const resolvedType = organizationType === 'general_clients' ? 'general_clients' : 'corporate';

    const org = await PupaOrganization.create({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      industry: industry?.trim() || (resolvedType === 'general_clients' ? 'Individual Coaching' : 'Corporate'),
      organizationType: resolvedType,
      contactPerson: contactPerson || {},
      logo: logo || '',
      programStartDate: programStartDate ? new Date(programStartDate) : Date.now(),
      tierStartDates: {
        seniorManagers: tierStartDates?.seniorManagers ? new Date(tierStartDates.seniorManagers) : null,
        managers: tierStartDates?.managers ? new Date(tierStartDates.managers) : null,
        teamLead: tierStartDates?.teamLead ? new Date(tierStartDates.teamLead) : null,
        teamMembers: tierStartDates?.teamMembers ? new Date(tierStartDates.teamMembers) : null,
      },
      spectatorAccess: {
        enabled: true,
        code: `SPEC-${code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
        generatedAt: new Date(),
        generatedBy: req.user?._id || null,
      },
    });

    // Create default evaluation config
    await PupaEvaluationConfig.create({
      organizationId: org._id,
      prePublished: false,
      midPublished: false,
      postPublished: false,
    });

    res.status(201).json({ success: true, organization: org });
  } catch (err) {
    console.error('Error creating organization:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const DEFAULT_TIERS = [
  'Senior managers',
  'Managers',
  'Team lead',
  'Team members',
];

const LEGACY_TIER_MAP = {
  'managerial': 'Senior managers',
  'managerial (senior)': 'Senior managers',
  'senior manager': 'Senior managers',
  'senior managers': 'Senior managers',
  'manager': 'Managers',
  'managers': 'Managers',
  'sub-managerial': 'Team lead',
  'sub-managerial (leads)': 'Team lead',
  'team lead': 'Team lead',
  'team leads': 'Team lead',
  'lead': 'Team lead',
  'general employee': 'Team members',
  'general employees': 'Team members',
  'employee': 'Team members',
  'team member': 'Team members',
  'team members': 'Team members',
};

export const normalizeDivision = (div, customTiers = []) => {
  if (!div) return 'Team members';
  const clean = div.toString().trim();
  const lower = clean.toLowerCase();

  // 1. Check legacy aliases first to guarantee backward-compatibility
  if (LEGACY_TIER_MAP[lower]) {
    return LEGACY_TIER_MAP[lower];
  }

  // 2. Check dynamic tiers for this organization
  const allTiers = [...DEFAULT_TIERS, ...(customTiers || [])];
  const match = allTiers.find((v) => v.toLowerCase() === lower);
  return match || clean;
};

export const getTierAbbreviation = (tierName, usedAbbrs = new Set()) => {
  if (!tierName) return 'TR';
  const clean = tierName.toString().trim();
  const lower = clean.toLowerCase();
  if (lower === 'senior managers' || lower === 'senior manager') return 'SM';
  if (lower === 'managers' || lower === 'manager') return 'M';
  if (lower === 'team lead' || lower === 'team leads') return 'TL';
  if (lower === 'team members' || lower === 'team member') return 'TM';

  const words = clean.split(/[\s_-]+/).filter(Boolean);
  let abbr = '';
  if (words.length > 1) {
    abbr = words
      .map((w) => (/\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase()))
      .join('')
      .slice(0, 4);
  } else {
    abbr = clean.slice(0, 2).toUpperCase();
    if (!usedAbbrs.has(clean[0].toUpperCase())) {
      abbr = clean[0].toUpperCase();
    }
  }
  if (usedAbbrs.has(abbr) && clean.length >= 2) {
    abbr = clean.slice(0, 2).toUpperCase();
  }
  if (usedAbbrs.has(abbr) && clean.length >= 3) {
    abbr = clean.slice(0, 3).toUpperCase();
  }
  usedAbbrs.add(abbr);
  return abbr;
};

const getOrgDivisionStats = async (orgId, customTiers = []) => {
  const totalEmployees = await PupaEmployee.countDocuments({ organizationId: orgId, active: true });
  const seniorManagers = await PupaEmployee.countDocuments({
    organizationId: orgId,
    division: 'Senior managers',
    active: true,
  });
  const managers = await PupaEmployee.countDocuments({
    organizationId: orgId,
    division: 'Managers',
    active: true,
  });
  const teamLeads = await PupaEmployee.countDocuments({
    organizationId: orgId,
    division: 'Team lead',
    active: true,
  });
  const teamMembers = await PupaEmployee.countDocuments({
    organizationId: orgId,
    division: 'Team members',
    active: true,
  });

  const allTiers = [...DEFAULT_TIERS, ...(customTiers || [])];
  let divisionBreakdown = [];
  let divisionMap = {};
  const usedAbbrs = new Set(['SM', 'M', 'TL', 'TM']);

  try {
    const agg = await PupaEmployee.aggregate([
      { $match: { organizationId: new mongoose.Types.ObjectId(orgId), active: true } },
      { $group: { _id: '$division', count: { $sum: 1 } } },
    ]);

    agg.forEach((item) => {
      if (item._id) {
        const canonical = normalizeDivision(item._id, customTiers);
        divisionMap[canonical] = (divisionMap[canonical] || 0) + item.count;
        if (canonical !== item._id) {
          divisionMap[item._id] = item.count;
        }
      }
    });

    divisionBreakdown = allTiers.map((tier) => {
      const isCustom = !DEFAULT_TIERS.includes(tier);
      const abbr = isCustom ? getTierAbbreviation(tier, usedAbbrs) : getTierAbbreviation(tier);
      return {
        name: tier,
        abbr,
        isCustom,
        count: divisionMap[tier] || 0,
      };
    });

    agg.forEach((item) => {
      const canonical = item._id ? normalizeDivision(item._id, customTiers) : null;
      if (canonical && !allTiers.some((t) => t.toLowerCase() === canonical.toLowerCase())) {
        const abbr = getTierAbbreviation(canonical, usedAbbrs);
        divisionBreakdown.push({
          name: canonical,
          abbr,
          isCustom: true,
          count: divisionMap[canonical] || item.count,
        });
      }
    });
  } catch (aggErr) {
    console.error('Error aggregating division stats:', aggErr);
    divisionBreakdown = allTiers.map((tier) => {
      const isCustom = !DEFAULT_TIERS.includes(tier);
      const abbr = isCustom ? getTierAbbreviation(tier, usedAbbrs) : getTierAbbreviation(tier);
      return {
        name: tier,
        abbr,
        isCustom,
        count: 0,
      };
    });
  }

  return {
    totalEmployees,
    seniorManagers,
    managers,
    teamLeads,
    teamMembers,
    divisionBreakdown,
    divisionMap,
  };
};

export const getOrganizations = async (req, res) => {
  try {
    const query = req.user?.role === 'spectator'
      ? { _id: req.user.organizationId }
      : (req.user?.role === 'faculty' ? { assignedFaculty: req.user._id } : {});

    const orgs = await PupaOrganization.find(query)
      .populate('assignedFaculty', '_id name email phone')
      .sort({ createdAt: -1 })
      .lean();

    // Attach summary stats to each organization
    const orgsWithStats = await Promise.all(
      orgs.map(async (org) => {
        const stats = await getOrgDivisionStats(org._id, org.customTiers || []);
        const evaluationsCount = await PupaEvaluationSubmission.countDocuments({ organizationId: org._id });

        return {
          ...org,
          stats: {
            ...stats,
            evaluationsCount,
          },
        };
      })
    );

    res.json({ success: true, organizations: orgsWithStats });
  } catch (err) {
    console.error('Error fetching organizations:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getOrganizationById = async (req, res) => {
  try {
    const { id } = req.params;
    const org = await PupaOrganization.findById(id)
      .populate('assignedFaculty', '_id name email phone')
      .lean();
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const config = await PupaEvaluationConfig.findOne({ organizationId: id });
    const stats = await getOrgDivisionStats(id, org.customTiers || []);

    res.json({
      success: true,
      organization: {
        ...org,
        config: config || {},
        stats,
      },
    });
  } catch (err) {
    console.error('Error fetching organization details:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getFacultyList = async (req, res) => {
  try {
    const faculty = await User.find({ role: 'faculty', isDisabled: { $ne: true } })
      .select('_id name email phone qualification')
      .sort({ name: 1 })
      .lean();
    res.json({ success: true, faculty });
  } catch (err) {
    console.error('Error fetching faculty list:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const assignFacultyToOrganization = async (req, res) => {
  try {
    const { id } = req.params;
    const { facultyIds } = req.body;
    const org = await PupaOrganization.findByIdAndUpdate(
      id,
      { assignedFaculty: facultyIds || [] },
      { new: true }
    ).populate('assignedFaculty', '_id name email phone');

    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    res.json({
      success: true,
      organization: org,
      message: 'Faculty assigned to organization successfully',
    });
  } catch (err) {
    console.error('Error assigning faculty to organization:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getFacultyAssignedOrganizations = async (req, res) => {
  try {
    const query = req.user.role === 'admin' ? {} : { assignedFaculty: req.user._id };
    const orgs = await PupaOrganization.find(query)
      .populate('assignedFaculty', '_id name email phone')
      .sort({ createdAt: -1 })
      .lean();

    const orgsWithStats = await Promise.all(
      orgs.map(async (org) => {
        const stats = await getOrgDivisionStats(org._id, org.customTiers || []);
        const evaluationsCount = await PupaEvaluationSubmission.countDocuments({ organizationId: org._id });
        return {
          ...org,
          stats: {
            ...stats,
            evaluationsCount,
          },
        };
      })
    );

    res.json({ success: true, organizations: orgsWithStats });
  } catch (err) {
    console.error('Error fetching faculty assigned organizations:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const updateOrganization = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      code,
      industry,
      organizationType,
      contactPerson,
      programStartDate,
      tierStartDates,
      environmentScope,
      leaderboardConfig,
    } = req.body;

    const org = await PupaOrganization.findById(id);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    if (name) org.name = name.trim();
    if (code) org.code = code.trim().toUpperCase();
    if (industry !== undefined) org.industry = industry.trim();
    if (organizationType === 'corporate' || organizationType === 'general_clients') {
      org.organizationType = organizationType;
    }
    if (contactPerson) org.contactPerson = contactPerson;
    if (programStartDate !== undefined) {
      org.programStartDate = programStartDate ? new Date(programStartDate) : org.programStartDate;
    }
    if (tierStartDates !== undefined) {
      org.tierStartDates = {
        seniorManagers: tierStartDates?.seniorManagers ? new Date(tierStartDates.seniorManagers) : (org.tierStartDates?.seniorManagers || null),
        managers: tierStartDates?.managers ? new Date(tierStartDates.managers) : (org.tierStartDates?.managers || null),
        teamLead: tierStartDates?.teamLead ? new Date(tierStartDates.teamLead) : (org.tierStartDates?.teamLead || null),
        teamMembers: tierStartDates?.teamMembers ? new Date(tierStartDates.teamMembers) : (org.tierStartDates?.teamMembers || null),
      };
    }
    if (environmentScope !== undefined) {
      org.environmentScope = {
        mode: ['within', 'across_all', 'selective'].includes(environmentScope?.mode)
          ? environmentScope.mode
          : (org.environmentScope?.mode || 'within'),
        appliesTo: ['both', 'leaderboards_only', 'feed_only'].includes(environmentScope?.appliesTo)
          ? environmentScope.appliesTo
          : (org.environmentScope?.appliesTo || 'both'),
        selectiveClusters: Array.isArray(environmentScope?.selectiveClusters)
          ? environmentScope.selectiveClusters
              .map((c) => ({
                clusterName: (c.clusterName || 'Custom Group').trim(),
                tiers: Array.isArray(c.tiers) ? c.tiers.map((t) => t.trim()).filter(Boolean) : [],
              }))
              .filter((c) => c.clusterName && c.tiers.length > 0)
          : (org.environmentScope?.selectiveClusters || []),
      };
    }
    if (leaderboardConfig !== undefined) {
      org.leaderboardConfig = {
        timeframe: ['all_time', 'weekly', '21_days', '30_days', 'custom_date'].includes(leaderboardConfig?.timeframe)
          ? leaderboardConfig.timeframe
          : (org.leaderboardConfig?.timeframe || 'all_time'),
        customStartDate: leaderboardConfig?.customStartDate ? new Date(leaderboardConfig.customStartDate) : null,
        customEndDate: leaderboardConfig?.customEndDate ? new Date(leaderboardConfig.customEndDate) : null,
      };
    }

    await org.save();
    const stats = await getOrgDivisionStats(org._id, org.customTiers || []);
    const evaluationsCount = await PupaEvaluationSubmission.countDocuments({ organizationId: org._id });
    res.json({
      success: true,
      organization: {
        ...org.toObject(),
        stats: { ...stats, evaluationsCount },
      },
    });
  } catch (err) {
    console.error('Error updating organization:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteOrganization = async (req, res) => {
  try {
    const { id } = req.params;

    const org = await PupaOrganization.findByIdAndDelete(id);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    // Cascade delete config, employees and user accounts associated
    await PupaEvaluationConfig.deleteMany({ organizationId: id });
    const employees = await PupaEmployee.find({ organizationId: id });
    const userIds = employees.map((e) => e.userId);
    await User.deleteMany({ _id: { $in: userIds } });
    await PupaEmployee.deleteMany({ organizationId: id });
    await PupaEvaluationSubmission.deleteMany({ organizationId: id });

    res.json({ success: true, message: `Organisation "${org.name}" deleted successfully.` });
  } catch (err) {
    console.error('Error deleting organization:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// --- Employees ---

export const getEmployees = async (req, res) => {
  try {
    const { organizationId, division, search, page, limit } = req.query;
    const filter = { active: true };

    if (req.user?.role === 'spectator') {
      filter.organizationId = req.user.organizationId;
    } else if (organizationId) {
      filter.organizationId = organizationId;
    }
    if (division) {
      filter.division = division;
    }
    if (search) {
      const searchRegex = new RegExp(search.trim(), 'i');
      filter.$or = [
        { firstName: searchRegex },
        { lastName: searchRegex },
        { email: searchRegex },
        { position: searchRegex },
      ];
    }

    const total = await PupaEmployee.countDocuments(filter);

    // If limit or page is specified, apply backend pagination
    const isPaginated = page !== undefined || limit !== undefined;
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = limit ? Math.max(1, parseInt(limit, 10)) : (isPaginated ? 15 : null);

    let query = PupaEmployee.find(filter)
      .populate('organizationId', 'name code')
      .populate('userId', 'email phone isDisabled role')
      .sort({ createdAt: -1 });

    if (limitNum) {
      query = query.skip((pageNum - 1) * limitNum).limit(limitNum);
    }

    const employees = await query.lean();

    res.json({
      success: true,
      count: employees.length,
      total,
      page: pageNum,
      limit: limitNum || total,
      totalPages: limitNum ? (Math.ceil(total / limitNum) || 1) : 1,
      employees,
    });
  } catch (err) {
    console.error('Error fetching employees:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const createSingleEmployee = async (req, res) => {
  try {
    const { organizationId, firstName, lastName, email, phone, position, division, subGroup, password } = req.body;

    if (!organizationId || !firstName || !lastName || !email) {
      return res.status(400).json({
        success: false,
        message: 'Organization, first name, last name, and email are mandatory.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone ? phone.trim() : '';
    const org = await PupaOrganization.findById(organizationId).lean();
    const isGeneralOrg = org?.organizationType === 'general_clients';

    const resolvedPosition = (position && position.trim()) ? position.trim() : (isGeneralOrg ? 'General Client' : '');
    const resolvedDivisionInput = (division && division.trim()) ? division.trim() : (isGeneralOrg ? 'General Client' : '');

    if (!resolvedPosition || !resolvedDivisionInput) {
      return res.status(400).json({
        success: false,
        message: 'Position and division are mandatory for corporate organizations.',
      });
    }

    const normalizedDivision = isGeneralOrg
      ? 'General Client'
      : normalizeDivision(resolvedDivisionInput, org?.customTiers || []);

    // Check existing User
    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(400).json({ success: false, message: `Email ${cleanEmail} is already registered.` });
    }

    // Default password to email itself if not provided
    const rawPassword = (password && password.trim()) ? password.trim() : cleanEmail;

    const newUser = await User.create({
      name: `${firstName.trim()} ${lastName.trim()}`,
      email: cleanEmail,
      phone: cleanPhone,
      password: rawPassword,
      role: 'employee',
    });

    const newEmployee = await PupaEmployee.create({
      userId: newUser._id,
      organizationId,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: cleanEmail,
      phone: cleanPhone,
      position: resolvedPosition,
      division: normalizedDivision,
      subGroup: subGroup ? subGroup.toString().trim() : null,
      onboardingStatus: {
        preAssessmentCompleted: false,
      },
    });

    if (subGroup && subGroup.toString().trim()) {
      await PupaSubGroup.findOneAndUpdate(
        { organizationId, tier: normalizedDivision, name: subGroup.toString().trim() },
        { $setOnInsert: { organizationId, tier: normalizedDivision, name: subGroup.toString().trim(), description: '' } },
        { upsert: true }
      ).catch((e) => console.error('Error auto-registering subGroup in createSingleEmployee:', e));
    }

    res.status(201).json({
      success: true,
      employee: newEmployee,
      credentials: { email: cleanEmail, initialPassword: rawPassword },
    });
  } catch (err) {
    console.error('Error creating single employee:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const bulkUploadEmployees = async (req, res) => {
  try {
    const { organizationId, employees } = req.body;

    if (!organizationId) {
      return res.status(400).json({ success: false, message: 'Organization ID is required' });
    }
    if (!employees || !Array.isArray(employees) || employees.length === 0) {
      return res.status(400).json({ success: false, message: 'No employees provided for import' });
    }

    const org = await PupaOrganization.findById(organizationId);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const validDivisions = [...DEFAULT_TIERS, ...(org.customTiers || [])];
    const results = {
      importedCount: 0,
      failedCount: 0,
      errors: [],
      importedList: [],
    };

    const salt = await bcrypt.genSalt(10);

    for (let i = 0; i < employees.length; i++) {
      const row = employees[i];
      const rowNum = i + 1;

      const firstName = row.firstName || row['First Name'] || '';
      const lastName = row.lastName || row['Last Name'] || '';
      const email = row.email || row['Email'] || '';
      const phone = row.phone || row['Phone'] || row['Phone Number'] || '';
      const position = row.position || row['Position'] || row['Designation'] || '';
      let rawDivision = row.division || row['Division'] || row['Tier'] || 'Team members';
      const subGroup = (row.subGroup || row['Sub-Group'] || row['Sub Group'] || '').toString().trim() || null;

      const division = normalizeDivision(rawDivision, org.customTiers || []);

      // Validate mandatory fields
      if (!firstName || !lastName || !email || !position) {
        results.failedCount++;
        results.errors.push({
          row: rowNum,
          email,
          reason: 'Missing mandatory fields (First Name, Last Name, Email, and Position are required)',
        });
        continue;
      }

      const cleanEmail = email.toString().trim().toLowerCase();
      const cleanPhone = phone.toString().trim();

      const existingUser = await User.findOne({ email: cleanEmail });
      if (existingUser) {
        results.failedCount++;
        results.errors.push({
          row: rowNum,
          email: cleanEmail,
          reason: `Email already registered in system`,
        });
        continue;
      }

      try {
        const rawPassword = cleanEmail;

        const newUser = await User.create({
          name: `${firstName.toString().trim()} ${lastName.toString().trim()}`,
          email: cleanEmail,
          phone: cleanPhone,
          password: rawPassword,
          role: 'employee',
        });

        const newEmp = await PupaEmployee.create({
          userId: newUser._id,
          organizationId: org._id,
          firstName: firstName.toString().trim(),
          lastName: lastName.toString().trim(),
          email: cleanEmail,
          phone: cleanPhone,
          position: position.toString().trim(),
          division,
          subGroup,
          onboardingStatus: {
            preAssessmentCompleted: false,
          },
        });

        if (subGroup) {
          await PupaSubGroup.findOneAndUpdate(
            { organizationId: org._id, tier: division, name: subGroup },
            { $setOnInsert: { organizationId: org._id, tier: division, name: subGroup, description: '' } },
            { upsert: true }
          ).catch((e) => console.error('Error auto-registering subGroup during import:', e));
        }

        results.importedCount++;
        results.importedList.push({
          id: newEmp._id,
          name: newUser.name,
          email: cleanEmail,
          division,
          subGroup,
          position,
          initialPassword: rawPassword,
        });
      } catch (insertErr) {
        results.failedCount++;
        results.errors.push({
          row: rowNum,
          email: cleanEmail,
          reason: insertErr.message,
        });
      }
    }

    res.json({
      success: true,
      message: `Successfully imported ${results.importedCount} employees (${results.failedCount} skipped)`,
      results,
    });
  } catch (err) {
    console.error('Error in bulk upload employees:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const updateEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const { firstName, lastName, email, phone, position, division, subGroup, organizationId } = req.body;

    const employee = await PupaEmployee.findById(id);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    if (firstName) employee.firstName = firstName.trim();
    if (lastName) employee.lastName = lastName.trim();
    if (phone !== undefined) employee.phone = phone ? phone.trim() : '';
    if (position) employee.position = position.trim();
    if (division) {
      const org = await PupaOrganization.findById(organizationId || employee.organizationId).lean();
      employee.division = normalizeDivision(division, org?.customTiers || []);
    }
    if (subGroup !== undefined) employee.subGroup = subGroup ? subGroup.toString().trim() : null;
    if (organizationId) employee.organizationId = organizationId;

    if (email && email.trim().toLowerCase() !== employee.email) {
      const cleanEmail = email.trim().toLowerCase();
      const existingUser = await User.findOne({ email: cleanEmail, _id: { $ne: employee.userId } });
      if (existingUser) {
        return res.status(400).json({ success: false, message: `Email ${cleanEmail} is already taken` });
      }
      employee.email = cleanEmail;
      await User.findByIdAndUpdate(employee.userId, { email: cleanEmail });
    }

    await employee.save();

    if (employee.subGroup) {
      await PupaSubGroup.findOneAndUpdate(
        { organizationId: employee.organizationId, tier: employee.division, name: employee.subGroup },
        { $setOnInsert: { organizationId: employee.organizationId, tier: employee.division, name: employee.subGroup, description: '' } },
        { upsert: true }
      ).catch((e) => console.error('Error auto-registering subGroup in updateEmployee:', e));
    }

    // Update User full name and phone
    await User.findByIdAndUpdate(employee.userId, {
      name: `${employee.firstName} ${employee.lastName}`,
      phone: employee.phone,
    });

    const updated = await PupaEmployee.findById(id)
      .populate('organizationId', 'name code')
      .populate('userId', 'email phone isDisabled role')
      .lean();

    res.json({ success: true, message: 'Employee profile updated successfully', employee: updated });
  } catch (err) {
    console.error('Error updating employee:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const toggleEmployeeStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const employee = await PupaEmployee.findById(id);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const user = await User.findById(employee.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Associated user account not found' });
    }

    user.isDisabled = !user.isDisabled;
    await user.save();

    res.json({
      success: true,
      isDisabled: user.isDisabled,
      message: `Account has been ${user.isDisabled ? 'disabled / deactivated' : 'enabled / activated'}.`,
    });
  } catch (err) {
    console.error('Error toggling employee status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const changeEmployeePassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const employee = await PupaEmployee.findById(id);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    const user = await User.findById(employee.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Associated user not found' });
    }

    user.password = password;
    await user.save();

    res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    console.error('Error changing employee password:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteEmployee = async (req, res) => {
  try {
    const { id } = req.params;
    const employee = await PupaEmployee.findById(id);
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }

    // Delete evaluation submissions
    await PupaEvaluationSubmission.deleteMany({ employeeId: id });

    // Delete User account
    if (employee.userId) {
      await User.findByIdAndDelete(employee.userId);
    }

    // Delete Employee record
    await PupaEmployee.findByIdAndDelete(id);

    res.json({ success: true, message: `Employee "${employee.firstName} ${employee.lastName}" deleted successfully.` });
  } catch (err) {
    console.error('Error deleting employee:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// --- Evaluation Config & Analytics ---

const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;
const getCurrentMonthKey = () => new Date().toISOString().slice(0, 7);

export const getEvaluationConfig = async (req, res) => {
  try {
    const { organizationId } = req.params;
    let config = await PupaEvaluationConfig.findOne({ organizationId });
    if (!config) {
      config = await PupaEvaluationConfig.create({
        organizationId,
        prePublished: false,
        midPublished: false,
        postPublished: false,
        monthlyCycles: [],
      });
    }

    const org = await PupaOrganization.findById(organizationId).select('organizationType').lean();
    const isGeneralOrg = org?.organizationType === 'general_clients';

    let availableMonths = [];
    if (isGeneralOrg) {
      const subMonths = await PupaEvaluationSubmission.distinct('month', {
        organizationId,
        month: { $regex: MONTH_KEY_REGEX },
      });
      const cycleMonths = (config.monthlyCycles || []).map((c) => c.month).filter((m) => MONTH_KEY_REGEX.test(m));
      const set = new Set([...subMonths, ...cycleMonths, getCurrentMonthKey()]);
      availableMonths = Array.from(set).sort().reverse();
    }

    res.json({ success: true, config, availableMonths });
  } catch (err) {
    console.error('Error fetching evaluation config:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const updateEvaluationConfig = async (req, res) => {
  try {
    const { organizationId } = req.params;
    const {
      month,
      prePublished,
      preTargetRoles,
      midPublished,
      midTargetRoles,
      postPublished,
      postTargetRoles,
      preUnlockedEmployees,
      midUnlockedEmployees,
      postUnlockedEmployees,
    } = req.body;

    const org = await PupaOrganization.findById(organizationId).select('organizationType').lean();
    const isGeneralOrg = org?.organizationType === 'general_clients';

    // Monthly cycle update for General Clients (Pre & Post only; Mid is disabled)
    if (isGeneralOrg && month && MONTH_KEY_REGEX.test(String(month).trim())) {
      const targetMonth = String(month).trim();
      let config = await PupaEvaluationConfig.findOne({ organizationId });
      if (!config) {
        config = await PupaEvaluationConfig.create({
          organizationId,
          prePublished: false,
          midPublished: false,
          postPublished: false,
          monthlyCycles: [],
        });
      }

      if (!Array.isArray(config.monthlyCycles)) {
        config.monthlyCycles = [];
      }

      let cycle = config.monthlyCycles.find((c) => c.month === targetMonth);
      if (!cycle) {
        config.monthlyCycles.push({
          month: targetMonth,
          prePublished: false,
          postPublished: false,
          preUnlockedEmployees: [],
          postUnlockedEmployees: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        cycle = config.monthlyCycles[config.monthlyCycles.length - 1];
      }

      if (prePublished !== undefined) cycle.prePublished = Boolean(prePublished);
      if (postPublished !== undefined) cycle.postPublished = Boolean(postPublished);
      if (Array.isArray(preUnlockedEmployees)) cycle.preUnlockedEmployees = preUnlockedEmployees;
      if (Array.isArray(postUnlockedEmployees)) cycle.postUnlockedEmployees = postUnlockedEmployees;
      cycle.updatedAt = new Date();
      config.updatedAt = new Date();

      await config.save();

      const subMonths = await PupaEvaluationSubmission.distinct('month', {
        organizationId,
        month: { $regex: MONTH_KEY_REGEX },
      });
      const cycleMonths = config.monthlyCycles.map((c) => c.month).filter((m) => MONTH_KEY_REGEX.test(m));
      const availableMonths = Array.from(new Set([...subMonths, ...cycleMonths, targetMonth, getCurrentMonthKey()]))
        .sort()
        .reverse();

      return res.json({ success: true, config, availableMonths });
    }

    const updateData = { updatedAt: new Date() };
    if (prePublished !== undefined) updateData.prePublished = prePublished;
    if (preTargetRoles !== undefined) updateData.preTargetRoles = preTargetRoles;
    if (!isGeneralOrg && midPublished !== undefined) updateData.midPublished = midPublished;
    if (!isGeneralOrg && midTargetRoles !== undefined) updateData.midTargetRoles = midTargetRoles;
    if (postPublished !== undefined) updateData.postPublished = postPublished;
    if (postTargetRoles !== undefined) updateData.postTargetRoles = postTargetRoles;
    if (Array.isArray(preUnlockedEmployees)) updateData.preUnlockedEmployees = preUnlockedEmployees;
    if (!isGeneralOrg && Array.isArray(midUnlockedEmployees)) updateData.midUnlockedEmployees = midUnlockedEmployees;
    if (Array.isArray(postUnlockedEmployees)) updateData.postUnlockedEmployees = postUnlockedEmployees;

    const config = await PupaEvaluationConfig.findOneAndUpdate(
      { organizationId },
      updateData,
      { new: true, upsert: true }
    );

    res.json({ success: true, config });
  } catch (err) {
    console.error('Error updating evaluation config:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/pupa/admin/organizations/:organizationId/evaluation-results/:phase
export const getEvaluationResults = async (req, res) => {
  try {
    const { organizationId, phase } = req.params;
    const { division, search, month } = req.query;

    const org = await PupaOrganization.findById(organizationId).select('organizationType').lean();
    const isGeneralOrg = org?.organizationType === 'general_clients';

    if (isGeneralOrg && phase === 'mid') {
      return res.status(400).json({
        success: false,
        message: 'Mid-Evaluation is disabled for General Clients. Only Pre and Post evaluations are supported.',
      });
    }

    const targetMonth = isGeneralOrg
      ? (month && MONTH_KEY_REGEX.test(String(month).trim()) ? String(month).trim() : getCurrentMonthKey())
      : '';

    const employeeFilter = { organizationId, active: true };
    if (!isGeneralOrg && division && division.toLowerCase() !== 'all') {
      employeeFilter.division = new RegExp(`^${division.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    }
    if (search) {
      const searchRegex = new RegExp(search.trim(), 'i');
      employeeFilter.$or = [
        { firstName: searchRegex },
        { lastName: searchRegex },
        { email: searchRegex },
        { position: searchRegex },
      ];
    }

    const subQuery = isGeneralOrg
      ? { organizationId, phase: { $in: ['pre', 'post'] } }
      : { organizationId };

    const [employees, allOrgEmployees, submissions, evalConfig] = await Promise.all([
      PupaEmployee.find(employeeFilter).sort({ firstName: 1 }).lean(),
      PupaEmployee.find({ organizationId, active: true }).select('division _id').lean(),
      PupaEvaluationSubmission.find(subQuery).lean(),
      isGeneralOrg ? PupaEvaluationConfig.findOne({ organizationId }).lean() : Promise.resolve(null),
    ]);

    if (isGeneralOrg) {
      // Group submissions per employee across all months AND for targetMonth
      const monthlyByEmp = {}; // empId -> { [monthKey]: { pre, post } }
      const allByEmp = {}; // empId -> [sub, ...]
      const monthSet = new Set([targetMonth, getCurrentMonthKey()]);

      (evalConfig?.monthlyCycles || []).forEach((c) => {
        if (c.month && MONTH_KEY_REGEX.test(c.month)) monthSet.add(c.month);
      });

      submissions.forEach((sub) => {
        const empId = sub.employeeId.toString();
        const subMonth = sub.month && MONTH_KEY_REGEX.test(sub.month)
          ? sub.month
          : (sub.submittedAt ? new Date(sub.submittedAt).toISOString().slice(0, 7) : targetMonth);
        monthSet.add(subMonth);

        if (!monthlyByEmp[empId]) monthlyByEmp[empId] = {};
        if (!monthlyByEmp[empId][subMonth]) monthlyByEmp[empId][subMonth] = { pre: null, post: null };
        monthlyByEmp[empId][subMonth][sub.phase] = { ...sub, month: subMonth };

        if (!allByEmp[empId]) allByEmp[empId] = [];
        allByEmp[empId].push({ ...sub, month: subMonth });
      });

      // Sort each employee's allSubmissions chronologically (month asc, pre before post)
      Object.keys(allByEmp).forEach((empId) => {
        allByEmp[empId].sort((a, b) => {
          if (a.month !== b.month) return a.month.localeCompare(b.month);
          if (a.phase === b.phase) return 0;
          return a.phase === 'pre' ? -1 : 1;
        });
      });

      const data = employees.map((emp) => {
        const empId = emp._id.toString();
        const empMonthly = monthlyByEmp[empId] || {};
        const monthSubs = empMonthly[targetMonth] || { pre: null, post: null };
        return {
          employee: emp,
          submissions: monthSubs,
          monthlySubmissions: empMonthly,
          allSubmissions: allByEmp[empId] || [],
          submitted: !!monthSubs[phase],
          submission: monthSubs[phase] || null,
        };
      });

      const availableMonths = Array.from(monthSet).sort().reverse();

      return res.json({
        success: true,
        phase,
        month: targetMonth,
        availableMonths,
        count: data.length,
        submittedCount: data.filter((d) => d.submitted).length,
        data,
        divisionsSummary: [],
      });
    }

    const submissionMap = {}; // employeeId -> { pre, mid, post }

    submissions.forEach((sub) => {
      const empId = sub.employeeId.toString();
      if (!submissionMap[empId]) {
        submissionMap[empId] = { pre: null, mid: null, post: null };
      }
      submissionMap[empId][sub.phase] = sub;
    });

    const data = employees.map((emp) => {
      const subs = submissionMap[emp._id.toString()] || { pre: null, mid: null, post: null };
      return {
        employee: emp,
        submissions: subs,
        submitted: !!subs[phase],
        submission: subs[phase] || null,
      };
    });

    // Compute dynamic breakdown per division
    const divisionMap = {};
    allOrgEmployees.forEach((emp) => {
      const d = emp.division || 'Team members';
      if (!divisionMap[d]) {
        divisionMap[d] = { name: d, total: 0, submitted: 0 };
      }
      divisionMap[d].total += 1;
      if (submissionMap[emp._id.toString()]?.[phase]) {
        divisionMap[d].submitted += 1;
      }
    });

    const divisionsSummary = Object.values(divisionMap);

    res.json({
      success: true,
      phase,
      count: data.length,
      submittedCount: data.filter((d) => d.submitted).length,
      data,
      divisionsSummary,
    });
  } catch (err) {
    console.error('Error fetching evaluation results:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/pupa/admin/organizations/:organizationId/evaluation/:phase/:employeeId
export const deleteEvaluationSubmission = async (req, res) => {
  try {
    const { organizationId, phase, employeeId } = req.params;
    const { month } = req.query;

    const filter = { organizationId, employeeId, phase };
    if (month && MONTH_KEY_REGEX.test(String(month).trim())) {
      filter.month = String(month).trim();
    }

    const deleted = await PupaEvaluationSubmission.findOneAndDelete(filter);

    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }

    if (phase === 'pre') {
      const remainingPre = await PupaEvaluationSubmission.countDocuments({
        employeeId,
        phase: 'pre',
      });
      if (remainingPre === 0) {
        await PupaEmployee.findByIdAndUpdate(employeeId, {
          'onboardingStatus.preAssessmentCompleted': false,
        });
      }
    }

    res.json({ success: true, message: `${phase.toUpperCase()} evaluation deleted successfully.` });
  } catch (err) {
    console.error('Error deleting submission:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/pupa/admin/organizations/:organizationId/evaluation-bulk-import/:phase
export const bulkImportEvaluationScores = async (req, res) => {
  try {
    const { organizationId, phase } = req.params;
    const { submissions, month } = req.body; // array of { employeeId, answers, dimensions, totalAverage }

    const org = await PupaOrganization.findById(organizationId).select('organizationType').lean();
    const isGeneralOrg = org?.organizationType === 'general_clients';

    if (isGeneralOrg && phase === 'mid') {
      return res.status(400).json({ success: false, message: 'Mid-Evaluation is disabled for General Clients.' });
    }

    const targetMonth = isGeneralOrg
      ? (month && MONTH_KEY_REGEX.test(String(month).trim()) ? String(month).trim() : getCurrentMonthKey())
      : '';

    if (!submissions || !Array.isArray(submissions)) {
      return res.status(400).json({ success: false, message: 'No submissions array provided.' });
    }

    let count = 0;
    for (const item of submissions) {
      const { employeeId, answers, dimensions, totalAverage } = item;
      const emp = await PupaEmployee.findById(employeeId);
      if (!emp) continue;

      await PupaEvaluationSubmission.findOneAndUpdate(
        { employeeId, phase, month: targetMonth },
        {
          userId: emp.userId,
          organizationId,
          division: emp.division,
          phase,
          month: targetMonth,
          answers,
          dimensions: dimensions || {},
          totalAverage: totalAverage || 0,
          submittedAt: new Date(),
        },
        { new: true, upsert: true }
      );

      if (phase === 'pre') {
        await PupaEmployee.findByIdAndUpdate(employeeId, {
          'onboardingStatus.preAssessmentCompleted': true,
        });
      }

      count++;
    }

    res.json({ success: true, message: `Successfully imported evaluation marks for ${count} employees!`, count });
  } catch (err) {
    console.error('Error in bulk importing evaluation scores:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const getEvaluationAnalytics = async (req, res) => {
  try {
    const { organizationId } = req.params;

    const submissions = await PupaEvaluationSubmission.find({ organizationId }).lean();

    const dimensionKeys = [
      'careerGrowth',
      'financialWellbeing',
      'physicalHealth',
      'emotionalWellbeing',
      'relationshipsFamily',
      'socialConnection',
      'personalGrowth',
      'workLifeHarmony',
    ];

    const phases = ['pre', 'mid', 'post'];
    const org = await PupaOrganization.findById(organizationId).lean();
    const customTiers = org?.customTiers || [];
    const divisions = Array.from(
      new Set([
        ...DEFAULT_TIERS,
        ...customTiers,
        ...submissions.map((s) => s.division).filter(Boolean),
      ])
    );

    // Structure metrics by phase & division
    const aggregated = {
      overall: {},
      byPhase: {},
      byDivision: {},
      totalSubmissions: submissions.length,
    };

    phases.forEach((ph) => {
      const phaseSubs = submissions.filter((s) => s.phase === ph);
      aggregated.byPhase[ph] = {
        count: phaseSubs.length,
        dimensions: {},
        average: 0,
      };

      dimensionKeys.forEach((key) => {
        const sum = phaseSubs.reduce((acc, curr) => acc + (curr.dimensions?.[key] || 0), 0);
        aggregated.byPhase[ph].dimensions[key] = phaseSubs.length > 0 ? Number((sum / phaseSubs.length).toFixed(1)) : 0;
      });

      const totalSum = phaseSubs.reduce((acc, curr) => acc + (curr.totalAverage || 0), 0);
      aggregated.byPhase[ph].average = phaseSubs.length > 0 ? Number((totalSum / phaseSubs.length).toFixed(1)) : 0;
    });

    divisions.forEach((div) => {
      const divSubs = submissions.filter((s) => normalizeDivision(s.division, customTiers) === div);
      aggregated.byDivision[div] = {
        count: divSubs.length,
        dimensions: {},
      };

      dimensionKeys.forEach((key) => {
        const sum = divSubs.reduce((acc, curr) => acc + (curr.dimensions?.[key] || 0), 0);
        aggregated.byDivision[div].dimensions[key] = divSubs.length > 0 ? Number((sum / divSubs.length).toFixed(1)) : 0;
      });
    });

    res.json({ success: true, analytics: aggregated });
  } catch (err) {
    console.error('Error fetching evaluation analytics:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const migrateTiers = async (req, res) => {
  try {
    const empSenior = await PupaEmployee.updateMany(
      { division: { $in: ['Managerial', 'managerial', 'Managerial (Senior)'] } },
      { $set: { division: 'Senior managers' } }
    );
    const empLead = await PupaEmployee.updateMany(
      { division: { $in: ['Sub-Managerial', 'sub-managerial', 'Sub-Managerial (Leads)'] } },
      { $set: { division: 'Team lead' } }
    );
    const empMembers = await PupaEmployee.updateMany(
      { division: { $in: ['General Employee', 'general employee', 'General Employees'] } },
      { $set: { division: 'Team members' } }
    );

    const subSenior = await PupaEvaluationSubmission.updateMany(
      { division: { $in: ['Managerial', 'managerial', 'Managerial (Senior)'] } },
      { $set: { division: 'Senior managers' } }
    );
    const subLead = await PupaEvaluationSubmission.updateMany(
      { division: { $in: ['Sub-Managerial', 'sub-managerial', 'Sub-Managerial (Leads)'] } },
      { $set: { division: 'Team lead' } }
    );
    const subMembers = await PupaEvaluationSubmission.updateMany(
      { division: { $in: ['General Employee', 'general employee', 'General Employees'] } },
      { $set: { division: 'Team members' } }
    );

    // Also update target roles in configs
    const configs = await PupaEvaluationConfig.find();
    let configsUpdated = 0;
    for (const cfg of configs) {
      let changed = false;
      const updateList = (list) => {
        if (!list || !Array.isArray(list)) return list;
        return list.map((item) => {
          const norm = normalizeDivision(item);
          if (norm !== item && norm !== 'Team members') {
            changed = true;
            return norm;
          }
          return item;
        });
      };
      const newPre = updateList(cfg.preTargetRoles);
      const newMid = updateList(cfg.midTargetRoles);
      const newPost = updateList(cfg.postTargetRoles);
      if (changed) {
        cfg.preTargetRoles = newPre;
        cfg.midTargetRoles = newMid;
        cfg.postTargetRoles = newPost;
        await cfg.save();
        configsUpdated++;
      }
    }

    res.json({
      success: true,
      message: 'Tiers successfully migrated to 4 corporate tiers.',
      details: {
        employees: {
          seniorManagersUpdated: empSenior.modifiedCount,
          teamLeadsUpdated: empLead.modifiedCount,
          teamMembersUpdated: empMembers.modifiedCount,
        },
        submissions: {
          seniorManagersUpdated: subSenior.modifiedCount,
          teamLeadsUpdated: subLead.modifiedCount,
          teamMembersUpdated: subMembers.modifiedCount,
        },
        configsUpdated,
      },
    });
  } catch (err) {
    console.error('Error during tier migration:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// --- Spectator Access Code Generation & Rotation ---

export const generateSpectatorCode = async (req, res) => {
  try {
    const { id } = req.params;
    const org = await PupaOrganization.findById(id);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const cleanOrgCode = (org.code || 'PUPA').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const newCode = `SPEC-${cleanOrgCode}-${randomSuffix}`;

    org.spectatorAccess = {
      enabled: true,
      code: newCode,
      generatedAt: new Date(),
      generatedBy: req.user?._id || null,
    };

    await org.save();

    res.json({
      success: true,
      message: `Spectator code generated successfully: ${newCode}`,
      spectatorAccess: org.spectatorAccess,
      organization: org,
    });
  } catch (err) {
    console.error('Error generating spectator code:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const toggleSpectatorAccess = async (req, res) => {
  try {
    const { id } = req.params;
    const { enabled } = req.body;
    const org = await PupaOrganization.findById(id);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    if (!org.spectatorAccess || !org.spectatorAccess.code) {
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const cleanOrgCode = (org.code || 'PUPA').toUpperCase().replace(/[^A-Z0-9]/g, '');
      org.spectatorAccess = {
        enabled: true,
        code: `SPEC-${cleanOrgCode}-${randomSuffix}`,
        generatedAt: new Date(),
        generatedBy: req.user?._id || null,
      };
    }

    if (typeof enabled === 'boolean') {
      org.spectatorAccess.enabled = enabled;
    } else {
      org.spectatorAccess.enabled = !org.spectatorAccess.enabled;
    }

    await org.save();

    res.json({
      success: true,
      message: `Spectator access is now ${org.spectatorAccess.enabled ? 'ENABLED' : 'DISABLED'}.`,
      spectatorAccess: org.spectatorAccess,
      organization: org,
    });
  } catch (err) {
    console.error('Error toggling spectator access:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// --- Organization Custom Tiers Management ---

export const getOrganizationTiers = async (req, res) => {
  try {
    const { id } = req.params;
    const org = await PupaOrganization.findById(id).lean();
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const customTiers = org.customTiers || [];
    const tiers = [...DEFAULT_TIERS, ...customTiers];

    // Compute live participant counts per tier
    const agg = await PupaEmployee.aggregate([
      { $match: { organizationId: new mongoose.Types.ObjectId(id), active: true } },
      { $group: { _id: '$division', count: { $sum: 1 } } },
    ]);
    const countsMap = {};
    agg.forEach((a) => {
      if (a._id) countsMap[a._id] = a.count;
    });

    res.json({
      success: true,
      defaultTiers: DEFAULT_TIERS,
      customTiers,
      tiers,
      counts: countsMap,
    });
  } catch (err) {
    console.error('Error fetching organization tiers:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const addOrganizationTier = async (req, res) => {
  try {
    const { id } = req.params;
    const { tierName } = req.body;

    if (!tierName || typeof tierName !== 'string' || !tierName.trim()) {
      return res.status(400).json({ success: false, message: 'Tier name is required' });
    }

    const trimmed = tierName.trim();

    if (DEFAULT_TIERS.some((d) => d.toLowerCase() === trimmed.toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: `'${trimmed}' already exists as a permanent system tier`,
      });
    }

    const org = await PupaOrganization.findById(id);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    org.customTiers = org.customTiers || [];
    if (org.customTiers.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: `'${trimmed}' already exists in this organization`,
      });
    }

    org.customTiers.push(trimmed);
    await org.save();

    const stats = await getOrgDivisionStats(org._id, org.customTiers || []);
    const evaluationsCount = await PupaEvaluationSubmission.countDocuments({ organizationId: org._id });

    res.json({
      success: true,
      message: `Tier '${trimmed}' added successfully`,
      defaultTiers: DEFAULT_TIERS,
      customTiers: org.customTiers,
      tiers: [...DEFAULT_TIERS, ...org.customTiers],
      organization: {
        ...org.toObject(),
        stats: { ...stats, evaluationsCount },
      },
    });
  } catch (err) {
    console.error('Error adding organization tier:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const deleteOrganizationTier = async (req, res) => {
  try {
    const { id, tierName } = req.params;
    const decodedName = decodeURIComponent(tierName).trim();

    if (DEFAULT_TIERS.some((d) => d.toLowerCase() === decodedName.toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: `'${decodedName}' is a permanent corporate tier and cannot be removed`,
      });
    }

    const org = await PupaOrganization.findById(id);
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    // Check if any employees currently belong to this tier
    const activeEmployeesCount = await PupaEmployee.countDocuments({
      organizationId: id,
      division: { $regex: new RegExp(`^${decodedName}$`, 'i') },
      active: true,
    });

    if (activeEmployeesCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete '${decodedName}' because ${activeEmployeesCount} active employee(s) are assigned to it. Reassign employees before removing this tier.`,
      });
    }

    org.customTiers = (org.customTiers || []).filter(
      (t) => t.toLowerCase() !== decodedName.toLowerCase()
    );
    await org.save();

    const stats = await getOrgDivisionStats(org._id, org.customTiers || []);
    const evaluationsCount = await PupaEvaluationSubmission.countDocuments({ organizationId: org._id });

    res.json({
      success: true,
      message: `Tier '${decodedName}' removed successfully`,
      defaultTiers: DEFAULT_TIERS,
      customTiers: org.customTiers,
      tiers: [...DEFAULT_TIERS, ...org.customTiers],
      organization: {
        ...org.toObject(),
        stats: { ...stats, evaluationsCount },
      },
    });
  } catch (err) {
    console.error('Error deleting organization tier:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};

export const exportOrganizationEmployees = async (req, res) => {
  try {
    const { id } = req.params;
    const org = await PupaOrganization.findById(id).lean();
    if (!org) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const employees = await PupaEmployee.find({ organizationId: id, active: true })
      .populate('userId', 'email phone isDisabled role')
      .sort({ firstName: 1, lastName: 1 })
      .lean();

    const customTiers = org.customTiers || [];
    const baseDivisions = [...DEFAULT_TIERS, ...customTiers];
    const extraDivisions = [];

    employees.forEach((emp) => {
      const div = normalizeDivision(emp.division || 'Team members', customTiers);
      if (
        !baseDivisions.some((d) => d.toLowerCase() === div.toLowerCase()) &&
        !extraDivisions.some((d) => d.toLowerCase() === div.toLowerCase())
      ) {
        extraDivisions.push(div);
      }
    });

    const allDivisions = [...baseDivisions, ...extraDivisions];

    if (req.query.download === '1' || req.query.format === 'xlsx') {
      const workbook = XLSX.utils.book_new();
      const usedSheetNames = new Set();
      const headers = [
        'S.No',
        'First Name',
        'Last Name',
        'Full Name',
        'Email',
        'Phone',
        'Position',
        'Division',
        'Sub-Group',
        'Pre-Assessment',
        'Account Status',
        'Enrolled Date',
      ];

      allDivisions.forEach((div) => {
        const divEmployees = employees.filter(
          (emp) => normalizeDivision(emp.division || 'Team members', customTiers).toLowerCase() === div.toLowerCase()
        );
        const rows = divEmployees.map((emp, idx) => ({
          'S.No': idx + 1,
          'First Name': emp.firstName || '',
          'Last Name': emp.lastName || '',
          'Full Name': `${emp.firstName || ''} ${emp.lastName || ''}`.trim(),
          'Email': emp.email || '',
          'Phone': emp.phone || '',
          'Position': emp.position || '',
          'Division': emp.division || div,
          'Sub-Group': emp.subGroup || '',
          'Pre-Assessment': emp.onboardingStatus?.preAssessmentCompleted ? 'Completed' : 'Pending',
          'Account Status': emp.userId?.isDisabled ? 'Disabled' : 'Active',
          'Enrolled Date': emp.createdAt ? new Date(emp.createdAt).toLocaleDateString('en-IN') : '',
        }));

        const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
        worksheet['!cols'] = [
          { wch: 6 },
          { wch: 18 },
          { wch: 18 },
          { wch: 28 },
          { wch: 30 },
          { wch: 16 },
          { wch: 24 },
          { wch: 18 },
          { wch: 16 },
          { wch: 16 },
          { wch: 15 },
          { wch: 15 },
        ];

        let sheetName = div.replace(/[\\/?*:[\]]/g, '').trim().slice(0, 31) || 'Division';
        let counter = 2;
        while (usedSheetNames.has(sheetName.toLowerCase())) {
          const suffix = `_${counter++}`;
          sheetName = `${div.replace(/[\\/?*:[\]]/g, '').trim().slice(0, 31 - suffix.length)}${suffix}`;
        }
        usedSheetNames.add(sheetName.toLowerCase());
        XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
      });

      const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
      const safeCode = (org.code || org.name || 'Organization').replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeCode}_Employees_By_Division.xlsx"`
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      return res.send(buffer);
    }

    res.json({
      success: true,
      organization: org,
      divisions: allDivisions,
      employees,
    });
  } catch (err) {
    console.error('Error exporting organization employees:', err);
    res.status(500).json({ success: false, message: err.message });
  }
};


