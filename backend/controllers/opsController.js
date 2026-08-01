const {
  readStore,
  writeStore,
  createDefaultOps,
  normalizeAdminProfile,
  mergePeopleLists,
  maxNextId,
  mergeAgentLocations,
  mergeNotifications,
} = require("../services/opsService");

function publicStore(store) {
  const safe = { ...store };
  delete safe.adminPassword;
  return safe;
}

function getOps(req, res) {
  return res.json({
    success: true,
    store: publicStore(readStore()),
  });
}

function putOps(req, res) {
  const incoming = req.body?.store;

  if (!incoming || typeof incoming !== "object") {
    return res.status(400).json({
      success: false,
      message: "بيانات العمليات غير صالحة",
    });
  }

  const current = readStore();
  const defaults = createDefaultOps();
  const agents = mergePeopleLists(
    current.agents || [],
    Array.isArray(incoming.agents) ? incoming.agents : []
  );
  const employees = mergePeopleLists(
    current.employees || [],
    Array.isArray(incoming.employees) ? incoming.employees : []
  );

  const store = {
    ...defaults,
    ...incoming,
    adminPassword: current.adminPassword || defaults.adminPassword,
    adminProfile: normalizeAdminProfile(
      incoming.adminProfile || current.adminProfile
    ),
    updatedAt: Math.max(
      Number(incoming.updatedAt) || 0,
      Number(current.updatedAt) || 0,
      Date.now()
    ),
    company: {
      ...defaults.company,
      ...(incoming.company || {}),
    },
    // Never replace people lists wholesale — stale clients were wiping new agents.
    agents,
    employees,
    customers: Array.isArray(incoming.customers) ? incoming.customers : [],
    orders: Array.isArray(incoming.orders) ? incoming.orders : [],
    attendance: Array.isArray(incoming.attendance) ? incoming.attendance : [],
    // Merge GPS tracks so a stale full-store PUT never wipes a fresher point.
    agentLocations: mergeAgentLocations(
      current.agentLocations || [],
      Array.isArray(incoming.agentLocations) ? incoming.agentLocations : []
    ),
    notifications: mergeNotifications(
      current.notifications || [],
      Array.isArray(incoming.notifications) ? incoming.notifications : []
    ),
    nextIds: {
      ...defaults.nextIds,
      ...(incoming.nextIds || {}),
      agent: maxNextId(
        agents,
        Math.max(
          Number(defaults.nextIds.agent) || 1,
          Number(current.nextIds?.agent) || 1,
          Number(incoming.nextIds?.agent) || 1
        )
      ),
      employee: maxNextId(
        employees,
        Math.max(
          Number(defaults.nextIds.employee) || 1,
          Number(current.nextIds?.employee) || 1,
          Number(incoming.nextIds?.employee) || 1
        )
      ),
      notification: Math.max(
        Number(defaults.nextIds.notification) || 1,
        Number(current.nextIds?.notification) || 1,
        Number(incoming.nextIds?.notification) || 1
      ),
    },
  };

  writeStore(store);

  return res.json({
    success: true,
    store: publicStore(readStore()),
  });
}

function listAgentLocations(req, res) {
  const maxAgeMinutes = Math.max(
    1,
    Number(req.query.maxAgeMinutes) || 180
  );
  const maxAgeMs = maxAgeMinutes * 60 * 1000;
  const now = Date.now();
  const store = readStore();

  const locations = mergeAgentLocations(store.agentLocations || [], []).filter(
    (item) => {
      const updated = item.updated_at ? new Date(item.updated_at).getTime() : 0;
      return Number.isFinite(updated) && now - updated <= maxAgeMs;
    }
  );

  return res.json({
    success: true,
    locations,
    serverTime: new Date().toISOString(),
  });
}

function updateAgentLocation(req, res) {
  const agentId = Number(req.body?.agentId);
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  const accuracy = Number(req.body?.accuracy);
  const agentName = String(req.body?.agentName || "مندوب").trim() || "مندوب";

  if (!Number.isFinite(agentId) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({
      success: false,
      message: "موقع المندوب غير صالح",
    });
  }

  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    return res.status(400).json({
      success: false,
      message: "إحداثيات المندوب غير صالحة",
    });
  }

  const store = readStore();
  const entry = {
    agent_id: agentId,
    agent_name: agentName,
    lat,
    lng,
    accuracy: Number.isFinite(accuracy) ? accuracy : null,
    updated_at: new Date().toISOString(),
  };

  store.agentLocations = mergeAgentLocations(store.agentLocations || [], [
    entry,
  ]);
  store.updatedAt = Date.now();
  writeStore(store);

  return res.json({
    success: true,
    location: entry,
  });
}

function listNotifications(req, res) {
  const unreadOnly = String(req.query.unreadOnly || "") === "1";
  const store = readStore();
  let notifications = Array.isArray(store.notifications)
    ? [...store.notifications]
    : [];

  if (unreadOnly) {
    notifications = notifications.filter((item) => !item.read);
  }

  notifications.sort((a, b) => {
    const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
    return bTime - aTime;
  });

  return res.json({
    success: true,
    notifications: notifications.slice(0, 50),
    unreadCount: notifications.filter((item) => !item.read).length,
  });
}

function markNotificationsRead(req, res) {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map((id) => Number(id)).filter((id) => Number.isFinite(id))
    : [];
  const markAll = Boolean(req.body?.all);

  const store = readStore();
  if (!Array.isArray(store.notifications)) {
    store.notifications = [];
  }

  store.notifications = store.notifications.map((item) => {
    if (markAll || ids.includes(Number(item.id))) {
      return { ...item, read: true };
    }
    return item;
  });
  store.updatedAt = Date.now();
  writeStore(store);

  return res.json({
    success: true,
    message: "تم تحديث الإشعارات",
    unreadCount: store.notifications.filter((item) => !item.read).length,
  });
}

function adminLogin(req, res) {
  const password = String(req.body?.password || "");
  const store = readStore();

  if (!password || password !== store.adminPassword) {
    return res.status(401).json({
      success: false,
      message: "كلمة مرور المدير غير صحيحة",
    });
  }

  const profile = normalizeAdminProfile(store.adminProfile);

  return res.json({
    success: true,
    token: `ops-admin-${Date.now()}`,
    user: {
      id: 1,
      name: profile.name || "المدير",
      email: "admin@gziraq.com",
      role: "admin",
      is_active: true,
      avatar: profile.avatar || "",
    },
  });
}

function changeAdminPassword(req, res) {
  const currentPassword = String(req.body?.currentPassword || "");
  const newPassword = String(req.body?.newPassword || "");

  if (newPassword.length < 6) {
    return res.status(400).json({
      success: false,
      message: "كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل",
    });
  }

  const store = readStore();

  if (!currentPassword || currentPassword !== store.adminPassword) {
    return res.status(401).json({
      success: false,
      message: "كلمة المرور الحالية غير صحيحة",
    });
  }

  store.adminPassword = newPassword;
  writeStore(store);

  return res.json({
    success: true,
    message: "تم تغيير كلمة مرور المدير",
  });
}

function activePeople(list = []) {
  return (list || []).filter((item) => item && item.is_active !== false);
}

function createAgent(req, res) {
  const cleanName = String(req.body?.name || "").trim();
  const cleanPin = String(req.body?.pin || "").trim();

  if (!cleanName || !/^\d{4}$/.test(cleanPin)) {
    return res.status(400).json({
      success: false,
      message: "أدخل اسم المندوب و PIN من 4 أرقام",
    });
  }

  const store = readStore();
  store.agents = Array.isArray(store.agents) ? store.agents : [];
  store.nextIds = store.nextIds || createDefaultOps().nextIds;

  if (
    store.agents.some(
      (item) => item.is_active !== false && String(item.pin) === cleanPin
    )
  ) {
    return res.status(409).json({
      success: false,
      message: "رمز PIN مستخدم مسبقًا",
    });
  }

  store.nextIds.agent = maxNextId(store.agents, store.nextIds.agent);
  const agent = {
    id: store.nextIds.agent++,
    name: cleanName,
    pin: cleanPin,
    role: "delivery",
    is_active: true,
    created_at: new Date().toISOString(),
  };

  store.agents = mergePeopleLists(store.agents, [agent]);
  store.updatedAt = Date.now();
  writeStore(store);

  return res.status(201).json({
    success: true,
    agent,
    agents: activePeople(store.agents),
  });
}

function deleteAgent(req, res) {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({
      success: false,
      message: "معرّف المندوب غير صالح",
    });
  }

  const store = readStore();
  store.agents = Array.isArray(store.agents) ? store.agents : [];
  const existing = store.agents.find((item) => Number(item.id) === id);

  if (!existing) {
    return res.status(404).json({
      success: false,
      message: "المندوب غير موجود",
    });
  }

  store.agents = store.agents.map((item) =>
    Number(item.id) === id ? { ...item, is_active: false } : item
  );
  store.updatedAt = Date.now();
  writeStore(store);

  return res.json({
    success: true,
    message: "تم حذف المندوب",
    agents: activePeople(store.agents),
  });
}

function createEmployee(req, res) {
  const cleanName = String(req.body?.name || "").trim();
  const cleanPin = String(req.body?.pin || "").trim();

  if (!cleanName || !/^\d{4}$/.test(cleanPin)) {
    return res.status(400).json({
      success: false,
      message: "أدخل اسم الموظف و PIN من 4 أرقام",
    });
  }

  const store = readStore();
  store.employees = Array.isArray(store.employees) ? store.employees : [];
  store.nextIds = store.nextIds || createDefaultOps().nextIds;

  if (
    store.employees.some(
      (item) => item.is_active !== false && String(item.pin) === cleanPin
    )
  ) {
    return res.status(409).json({
      success: false,
      message: "رمز PIN مستخدم مسبقًا",
    });
  }

  store.nextIds.employee = maxNextId(store.employees, store.nextIds.employee);
  const employee = {
    id: store.nextIds.employee++,
    name: cleanName,
    pin: cleanPin,
    role: "employee",
    is_active: true,
    created_at: new Date().toISOString(),
  };

  store.employees = mergePeopleLists(store.employees, [employee]);
  store.updatedAt = Date.now();
  writeStore(store);

  return res.status(201).json({
    success: true,
    employee,
    employees: activePeople(store.employees),
  });
}

function deleteEmployee(req, res) {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({
      success: false,
      message: "معرّف الموظف غير صالح",
    });
  }

  const store = readStore();
  store.employees = Array.isArray(store.employees) ? store.employees : [];
  const existing = store.employees.find((item) => Number(item.id) === id);

  if (!existing) {
    return res.status(404).json({
      success: false,
      message: "الموظف غير موجود",
    });
  }

  store.employees = store.employees.map((item) =>
    Number(item.id) === id ? { ...item, is_active: false } : item
  );
  store.updatedAt = Date.now();
  writeStore(store);

  return res.json({
    success: true,
    message: "تم حذف الموظف",
    employees: activePeople(store.employees),
  });
}

module.exports = {
  getOps,
  putOps,
  listAgentLocations,
  updateAgentLocation,
  listNotifications,
  markNotificationsRead,
  createAgent,
  deleteAgent,
  createEmployee,
  deleteEmployee,
  adminLogin,
  changeAdminPassword,
};
