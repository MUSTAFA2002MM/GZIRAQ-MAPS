const OPS_KEY = "gziraq_ops_store_v1";

const API_URL =
  import.meta.env.VITE_API_URL !== undefined
    ? import.meta.env.VITE_API_URL
    : "https://elegant-commitment-production-336a.up.railway.app";

const DEFAULT_COMPANY = {
  lat: 33.3152,
  lng: 44.3661,
  radiusMeters: 100,
  autoCheckoutHour: 23,
  name: "موقع الشركة",
  requireGeofence: true,
};

function todayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Reject missing, NaN, and Null Island (0,0) which pull the map to the ocean. */
export function isValidCoords(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return false;
  if (latitude === 0 && longitude === 0) return false;
  return true;
}

/** Extract lat/lng from common Google Maps / Apple Maps URL formats. */
export function parseMapsUrlCoords(url) {
  const text = String(url || "").trim();
  if (!text) return null;

  const patterns = [
    /@(-?\d+\.?\d*),\s*(-?\d+\.?\d*)/,
    /!3d(-?\d+\.?\d*)!4d(-?\d+\.?\d*)/,
    /[?&](?:q|query|ll)=(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)/i,
    /[?&]destination=(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)/i,
    /\/search\/\s*(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)/,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (isValidCoords(lat, lng)) return { lat, lng };
  }

  return null;
}

export function buildCustomerMapsLink(customer) {
  if (!customer) return "";
  const mapsUrl = String(customer.mapsUrl || "").trim();
  if (mapsUrl) return mapsUrl;

  if (isValidCoords(customer.latitude, customer.longitude)) {
    return `https://www.google.com/maps/search/?api=1&query=${customer.latitude},${customer.longitude}`;
  }

  const address = String(customer.address || "").trim();
  if (address) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }

  return "";
}

function resolveCustomerCoords({ mapsUrl, latitude, longitude }) {
  if (isValidCoords(latitude, longitude)) {
    return {
      latitude: Number(latitude),
      longitude: Number(longitude),
    };
  }

  const parsed = parseMapsUrlCoords(mapsUrl);
  if (parsed) {
    return { latitude: parsed.lat, longitude: parsed.lng };
  }

  return { latitude: null, longitude: null };
}

function createDefaultOps() {
  return {
    adminPassword: "Admin@123456",
    adminProfile: {
      name: "مصطفى كوانزو",
      avatar: "",
    },
    company: { ...DEFAULT_COMPANY },
    agents: [],
    employees: [],
    customers: [],
    orders: [],
    attendance: [],
    agentLocations: [],
    notifications: [],
    updatedAt: 0,
    nextIds: {
      agent: 1,
      employee: 1,
      customer: 1,
      order: 1,
      attendance: 1,
      notification: 1,
    },
  };
}

function normalizeAdminProfile(profile) {
  const defaults = createDefaultOps().adminProfile;
  const source = profile || {};
  return {
    name: String(source.name || defaults.name).trim() || defaults.name,
    avatar: String(source.avatar || "").trim(),
  };
}

function normalizeCompany(company) {
  const source = company || {};
  const lat = Number(source.lat);
  const lng = Number(source.lng);
  const radiusMeters = Number(source.radiusMeters);

  return {
    ...DEFAULT_COMPANY,
    ...source,
    lat: Number.isFinite(lat) ? lat : DEFAULT_COMPANY.lat,
    lng: Number.isFinite(lng) ? lng : DEFAULT_COMPANY.lng,
    radiusMeters: Number.isFinite(radiusMeters) && radiusMeters > 0
      ? radiusMeters
      : DEFAULT_COMPANY.radiusMeters,
    name: String(source.name || DEFAULT_COMPANY.name).trim() || DEFAULT_COMPANY.name,
    requireGeofence: source.requireGeofence !== false,
  };
}

function normalizeStore(parsed) {
  const next = {
    ...createDefaultOps(),
    ...parsed,
    adminProfile: normalizeAdminProfile(parsed?.adminProfile),
    company: normalizeCompany(parsed?.company),
    agents: parsed?.agents || [],
    employees: parsed?.employees || [],
    customers: parsed?.customers || [],
    orders: parsed?.orders || [],
    attendance: parsed?.attendance || [],
    agentLocations: parsed?.agentLocations || [],
    notifications: parsed?.notifications || [],
    updatedAt: Number(parsed?.updatedAt) || 0,
    nextIds: {
      ...createDefaultOps().nextIds,
      ...(parsed?.nextIds || {}),
    },
  };

  // Never keep admin password in browser storage.
  delete next.adminPassword;
  return next;
}

function readLocalOps() {
  try {
    const raw = localStorage.getItem(OPS_KEY);
    if (!raw) {
      const initial = createDefaultOps();
      localStorage.setItem(OPS_KEY, JSON.stringify(initial));
      return initial;
    }
    return normalizeStore(JSON.parse(raw));
  } catch {
    const initial = createDefaultOps();
    localStorage.setItem(OPS_KEY, JSON.stringify(initial));
    return initial;
  }
}

function writeLocalOps(store) {
  localStorage.setItem(OPS_KEY, JSON.stringify(store));
}

function storeHasData(store) {
  return (
    store.agents.length > 0 ||
    store.employees.length > 0 ||
    store.customers.length > 0 ||
    store.orders.length > 0 ||
    store.attendance.length > 0 ||
    (store.agentLocations || []).length > 0
  );
}

/** Keep every agent/employee id from both sides; soft-delete wins. */
function mergePeopleLists(current = [], incoming = []) {
  const map = new Map();

  for (const item of [...(current || []), ...(incoming || [])]) {
    if (!item || item.id == null) continue;
    const id = Number(item.id);
    if (!Number.isFinite(id)) continue;

    const normalized = {
      ...item,
      id,
      name: String(item.name || "").trim() || "بدون اسم",
      pin: String(item.pin || "").trim(),
      is_active: item.is_active !== false,
      created_at: item.created_at || new Date().toISOString(),
    };

    const prev = map.get(id);
    if (!prev) {
      map.set(id, normalized);
      continue;
    }

    if (prev.is_active === false || normalized.is_active === false) {
      map.set(id, {
        ...prev,
        ...normalized,
        is_active: false,
      });
      continue;
    }

    map.set(id, { ...prev, ...normalized });
  }

  return Array.from(map.values()).sort((a, b) => Number(b.id) - Number(a.id));
}

function activePeople(list = []) {
  return (list || []).filter((item) => item && item.is_active !== false);
}

function mergePeopleIntoStore(base, other) {
  const agents = mergePeopleLists(base.agents, other?.agents);
  const employees = mergePeopleLists(base.employees, other?.employees);
  const nextIds = {
    ...(base.nextIds || {}),
  };
  const maxAgentId = agents.reduce(
    (max, item) => (Number(item.id) > max ? Number(item.id) : max),
    0
  );
  const maxEmployeeId = employees.reduce(
    (max, item) => (Number(item.id) > max ? Number(item.id) : max),
    0
  );
  nextIds.agent = Math.max(
    Number(base.nextIds?.agent) || 1,
    Number(other?.nextIds?.agent) || 1,
    maxAgentId + 1
  );
  nextIds.employee = Math.max(
    Number(base.nextIds?.employee) || 1,
    Number(other?.nextIds?.employee) || 1,
    maxEmployeeId + 1
  );

  return {
    ...base,
    agents,
    employees,
    nextIds,
  };
}

let opsQueue = Promise.resolve();

function withOpsLock(task) {
  const run = opsQueue.then(task, task);
  opsQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function pullRemoteOps() {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(`${API_URL}/api/ops`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeout);

    if (!response.ok) {
      console.warn("ops sync failed:", response.status);
      return null;
    }
    const data = await response.json();
    return data?.store ? normalizeStore(data.store) : null;
  } catch (error) {
    console.warn("ops sync error:", error);
    return null;
  }
}

async function pushRemoteOps(store) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const response = await fetch(`${API_URL}/api/ops`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ store }),
    signal: controller.signal,
  });
  clearTimeout(timeout);

  if (!response.ok) {
    throw new Error(`فشل حفظ البيانات على السيرفر (${response.status})`);
  }

  const data = await response.json().catch(() => ({}));
  return data?.store ? normalizeStore(data.store) : normalizeStore(store);
}

async function syncOpsFromServer() {
  const remote = await pullRemoteOps();
  const local = readLocalOps();

  if (!remote) {
    return local;
  }

  const localTs = Number(local.updatedAt) || 0;
  const remoteTs = Number(remote.updatedAt) || 0;

  // Keep newer local edits (e.g. just-added agents) and push them up —
  // but always merge people lists first so we never overwrite remote agents.
  if (localTs > remoteTs && storeHasData(local)) {
    try {
      const mergedLocal = mergePeopleIntoStore(local, remote);
      const saved = await pushRemoteOps(mergedLocal);
      const finalStore = mergePeopleIntoStore(saved, mergedLocal);
      writeLocalOps({
        ...finalStore,
        updatedAt: Math.max(localTs, Number(saved.updatedAt) || 0),
      });
      return readLocalOps();
    } catch (error) {
      console.warn("ops push during sync failed:", error);
      return mergePeopleIntoStore(local, remote);
    }
  }

  if (!storeHasData(remote) && storeHasData(local)) {
    try {
      const saved = await pushRemoteOps(local);
      writeLocalOps(mergePeopleIntoStore(saved, local));
      return readLocalOps();
    } catch (error) {
      console.warn("ops bootstrap push failed:", error);
      return local;
    }
  }

  const mergedRemote = mergePeopleIntoStore(remote, local);
  writeLocalOps({
    ...mergedRemote,
    updatedAt: Math.max(remoteTs, Number(mergedRemote.updatedAt) || 0),
  });
  return readLocalOps();
}

async function saveOps(store) {
  const next = {
    ...store,
    updatedAt: Date.now(),
  };
  writeLocalOps(next);

  try {
    const saved = await pushRemoteOps(next);
    const merged = {
      ...saved,
      updatedAt: Math.max(next.updatedAt, Number(saved.updatedAt) || 0),
    };
    writeLocalOps(merged);
    return merged;
  } catch (error) {
    console.warn("ops save push failed, kept local copy:", error);
    return next;
  }
}

function ok(data) {
  return { ok: true, status: 200, data: { success: true, ...data } };
}

function fail(message, status = 400) {
  return { ok: false, status, data: { success: false, message } };
}

function distanceMeters(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const DELIVERY_RADIUS_METERS = 150;

export const ORDER_STATUS = {
  registered: { key: "registered", label: "مسجل", color: "#2563eb" },
  nearby: { key: "nearby", label: "قريب", color: "#eab308" },
  delivered: { key: "delivered", label: "تم التسليم", color: "#16a34a" },
  returned: { key: "returned", label: "راجع", color: "#dc2626" },
  cancelled: { key: "cancelled", label: "ملغى", color: "#6b7280" },
};

export const opsApi = {
  async getCompany() {
    const store = await syncOpsFromServer();
    return store.company;
  },

  async setCompany({ lat, lng, radiusMeters, name, requireGeofence }) {
    const store = await syncOpsFromServer();
    const nextLat = Number(lat);
    const nextLng = Number(lng);
    const nextRadius = Number(radiusMeters);

    if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) {
      return fail("حدد موقع الشركة على الخريطة أو عبر GPS");
    }

    store.company = normalizeCompany({
      ...store.company,
      lat: nextLat,
      lng: nextLng,
      radiusMeters: Number.isFinite(nextRadius) ? nextRadius : store.company.radiusMeters,
      name: name !== undefined ? name : store.company.name,
      requireGeofence:
        requireGeofence !== undefined
          ? Boolean(requireGeofence)
          : store.company.requireGeofence !== false,
    });

    await saveOps(store);
    return ok({ company: store.company, message: "تم تثبيت موقع الشركة" });
  },

  async getAdminProfile() {
    const store = await syncOpsFromServer();
    return normalizeAdminProfile(store.adminProfile);
  },

  async updateAdminProfile({ name, avatar }) {
    const store = await syncOpsFromServer();
    const nextName = String(name || "").trim();
    const nextAvatar = String(avatar || "").trim();

    if (!nextName) {
      return fail("أدخل اسم المدير");
    }

    if (nextAvatar && !nextAvatar.startsWith("data:image/")) {
      return fail("صيغة صورة الملف الشخصي غير صالحة");
    }

    // Keep avatars reasonably small inside ops.json
    if (nextAvatar.length > 900_000) {
      return fail("الصورة كبيرة جدًا. اختر صورة أوضح وأصغر");
    }

    store.adminProfile = normalizeAdminProfile({
      name: nextName,
      avatar: nextAvatar,
    });

    await saveOps(store);
    return ok({
      profile: store.adminProfile,
      message: "تم حفظ الملف الشخصي للمدير",
    });
  },

  async refresh() {
    return syncOpsFromServer();
  },

  async verifyAdminPassword(password) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(`${API_URL}/api/ops/admin-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: String(password || "") }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return fail(data.message || "كلمة مرور المدير غير صحيحة", response.status);
      }

      return ok({
        token: data.token,
        user: data.user,
      });
    } catch {
      return fail("تعذر الاتصال بالسيرفر لتسجيل الدخول", 503);
    }
  },

  async changeAdminPassword({ currentPassword, newPassword, confirmPassword }) {
    if (String(newPassword || "") !== String(confirmPassword || "")) {
      return fail("تأكيد كلمة المرور غير مطابق");
    }

    if (String(newPassword || "").length < 6) {
      return fail("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(`${API_URL}/api/ops/admin-password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: String(currentPassword || ""),
          newPassword: String(newPassword || ""),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        return fail(data.message || "تعذر تغيير كلمة المرور", response.status);
      }

      return ok({ message: data.message || "تم تغيير كلمة مرور المدير" });
    } catch {
      return fail("تعذر الاتصال بالسيرفر", 503);
    }
  },

  async listAgents() {
    return withOpsLock(async () => {
      const store = await syncOpsFromServer();
      return ok({ agents: activePeople(store.agents) });
    });
  },

  async createAgent({ name, pin }) {
    return withOpsLock(async () => {
      const cleanName = String(name || "").trim();
      const cleanPin = String(pin || "").trim();

      if (!cleanName || !/^\d{4}$/.test(cleanPin)) {
        return fail("أدخل اسم المندوب و PIN من 4 أرقام");
      }

      try {
        const response = await fetch(`${API_URL}/api/ops/agents`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: cleanName, pin: cleanPin }),
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          if (response.status === 404 || response.status === 405) {
            throw new Error("people endpoint unavailable");
          }
          return fail(data.message || "تعذر إضافة المندوب", response.status);
        }

        const local = readLocalOps();
        const agents = mergePeopleLists(local.agents, [
          data.agent,
          ...(data.agents || []),
        ]);
        writeLocalOps({
          ...local,
          agents,
          updatedAt: Date.now(),
          nextIds: {
            ...local.nextIds,
            agent: Math.max(
              Number(local.nextIds?.agent) || 1,
              ...agents.map((item) => Number(item.id) + 1),
              1
            ),
          },
        });

        return {
          ok: true,
          status: 201,
          data: {
            success: true,
            agent: data.agent,
            agents: activePeople(agents),
          },
        };
      } catch {
        // Fallback to local save if dedicated endpoint is unavailable.
        const store = await syncOpsFromServer();
        if (store.agents.some((item) => item.is_active !== false && item.pin === cleanPin)) {
          return fail("رمز PIN مستخدم مسبقًا", 409);
        }

        const agent = {
          id: store.nextIds.agent++,
          name: cleanName,
          pin: cleanPin,
          role: "delivery",
          is_active: true,
          created_at: new Date().toISOString(),
        };
        store.agents = mergePeopleLists(store.agents, [agent]);
        const saved = await saveOps(store);
        return {
          ok: true,
          status: 201,
          data: {
            success: true,
            agent,
            agents: activePeople(saved.agents),
          },
        };
      }
    });
  },

  async deleteAgent(id) {
    return withOpsLock(async () => {
      try {
        const response = await fetch(`${API_URL}/api/ops/agents/${id}`, {
          method: "DELETE",
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          if (response.status === 404 || response.status === 405) {
            throw new Error("people endpoint unavailable");
          }
          return fail(data.message || "تعذر حذف المندوب", response.status);
        }

        const local = readLocalOps();
        const agents = (local.agents || []).map((item) =>
          Number(item.id) === Number(id)
            ? { ...item, is_active: false }
            : item
        );
        writeLocalOps({ ...local, agents, updatedAt: Date.now() });

        return ok({
          message: data.message || "تم حذف المندوب",
          agents: activePeople(agents),
        });
      } catch {
        const store = await syncOpsFromServer();
        store.agents = (store.agents || []).map((item) =>
          Number(item.id) === Number(id)
            ? { ...item, is_active: false }
            : item
        );
        const saved = await saveOps(store);
        return ok({
          message: "تم حذف المندوب",
          agents: activePeople(saved.agents),
        });
      }
    });
  },

  async listEmployees() {
    return withOpsLock(async () => {
      const store = await syncOpsFromServer();
      return ok({ employees: activePeople(store.employees) });
    });
  },

  async createEmployee({ name, pin }) {
    return withOpsLock(async () => {
      const cleanName = String(name || "").trim();
      const cleanPin = String(pin || "").trim();

      if (!cleanName || !/^\d{4}$/.test(cleanPin)) {
        return fail("أدخل اسم الموظف و PIN من 4 أرقام");
      }

      try {
        const response = await fetch(`${API_URL}/api/ops/employees`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: cleanName, pin: cleanPin }),
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          if (response.status === 404 || response.status === 405) {
            throw new Error("people endpoint unavailable");
          }
          return fail(data.message || "تعذر إضافة الموظف", response.status);
        }

        const local = readLocalOps();
        const employees = mergePeopleLists(local.employees, [
          data.employee,
          ...(data.employees || []),
        ]);
        writeLocalOps({
          ...local,
          employees,
          updatedAt: Date.now(),
          nextIds: {
            ...local.nextIds,
            employee: Math.max(
              Number(local.nextIds?.employee) || 1,
              ...employees.map((item) => Number(item.id) + 1),
              1
            ),
          },
        });

        return {
          ok: true,
          status: 201,
          data: {
            success: true,
            employee: data.employee,
            employees: activePeople(employees),
          },
        };
      } catch {
        const store = await syncOpsFromServer();
        if (
          store.employees.some(
            (item) => item.is_active !== false && item.pin === cleanPin
          )
        ) {
          return fail("رمز PIN مستخدم مسبقًا", 409);
        }

        const employee = {
          id: store.nextIds.employee++,
          name: cleanName,
          pin: cleanPin,
          role: "employee",
          is_active: true,
          created_at: new Date().toISOString(),
        };
        store.employees = mergePeopleLists(store.employees, [employee]);
        const saved = await saveOps(store);
        return {
          ok: true,
          status: 201,
          data: {
            success: true,
            employee,
            employees: activePeople(saved.employees),
          },
        };
      }
    });
  },

  async deleteEmployee(id) {
    return withOpsLock(async () => {
      try {
        const response = await fetch(`${API_URL}/api/ops/employees/${id}`, {
          method: "DELETE",
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          if (response.status === 404 || response.status === 405) {
            throw new Error("people endpoint unavailable");
          }
          return fail(data.message || "تعذر حذف الموظف", response.status);
        }

        const local = readLocalOps();
        const employees = (local.employees || []).map((item) =>
          Number(item.id) === Number(id)
            ? { ...item, is_active: false }
            : item
        );
        writeLocalOps({ ...local, employees, updatedAt: Date.now() });

        return ok({
          message: data.message || "تم حذف الموظف",
          employees: activePeople(employees),
        });
      } catch {
        const store = await syncOpsFromServer();
        store.employees = (store.employees || []).map((item) =>
          Number(item.id) === Number(id)
            ? { ...item, is_active: false }
            : item
        );
        const saved = await saveOps(store);
        return ok({
          message: "تم حذف الموظف",
          employees: activePeople(saved.employees),
        });
      }
    });
  },

  async loginByPin({ role, id, pin, location }) {
    const store = await syncOpsFromServer();
    const list = role === "delivery" ? store.agents : store.employees;
    const person = list.find((item) => Number(item.id) === Number(id));

    if (!person || String(person.pin) !== String(pin)) {
      return fail("الاسم أو رمز PIN غير صحيح", 401);
    }

    if (!person.is_active) {
      return fail("الحساب غير مفعّل", 403);
    }

    const lat = Number(location?.lat);
    const lng = Number(location?.lng);
    const hasLocation = Number.isFinite(lat) && Number.isFinite(lng);

    // Delivery agents must always share live GPS to log in.
    if (role === "delivery" && !hasLocation) {
      return fail(
        "مشاركة الموقع المباشر إجبارية لدخول المندوب. فعّل GPS واسمح بإذن الموقع",
        403
      );
    }

    // Employees need GPS when company geofence is enabled.
    if (
      role === "employee" &&
      store.company.requireGeofence !== false &&
      !hasLocation
    ) {
      return fail(
        "فعّل GPS وابقَ داخل نطاق موقع الشركة لتسجيل الدخول",
        403
      );
    }

    // Agents and employees must be inside company geofence to log in
    // (unless the admin disabled geographic check).
    if (
      (role === "delivery" || role === "employee") &&
      store.company.requireGeofence !== false &&
      hasLocation
    ) {
      const company = store.company;
      const meters = distanceMeters(
        { lat, lng },
        { lat: company.lat, lng: company.lng }
      );
      const accuracy = Number(location?.accuracy);
      const accuracyBuffer = Number.isFinite(accuracy)
        ? Math.min(Math.max(accuracy, 0), 150)
        : 50;
      const allowedRadius = Number(company.radiusMeters) + accuracyBuffer;

      if (meters > allowedRadius) {
        return fail(
          `الدخول ممنوع خارج نطاق الشركة. المسافة الحالية ${Math.round(meters)}م (المسموح ≈ ${Math.round(allowedRadius)}م)`,
          403
        );
      }
    }

    return ok({
      token: `local-${role}-${person.id}-${Date.now()}`,
      user: {
        id: person.id,
        name: person.name,
        role,
        is_active: true,
        pin: person.pin,
      },
      location: hasLocation
        ? {
            lat,
            lng,
            accuracy: Number(location?.accuracy) || null,
          }
        : null,
    });
  },

  async listCustomers(search = "") {
    const store = await syncOpsFromServer();
    const query = String(search || "").trim().toLowerCase();
    let customers = store.customers;

    if (query) {
      customers = customers.filter((item) => {
        const name = String(item.name || "").toLowerCase();
        const phone = String(item.phone || "").toLowerCase();
        const address = String(item.address || "").toLowerCase();
        return (
          name.includes(query) ||
          phone.includes(query) ||
          address.includes(query)
        );
      });
    }

    return ok({ customers });
  },

  async createCustomer({ name, mapsUrl, latitude, longitude, phone, address }) {
    const store = await syncOpsFromServer();
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    const cleanAddress = String(address || "").trim();
    const cleanMapsUrl = String(mapsUrl || "").trim();
    const coords = resolveCustomerCoords({
      mapsUrl: cleanMapsUrl,
      latitude,
      longitude,
    });

    if (!cleanName) {
      return fail("أدخل اسم الزبون");
    }

    if (!cleanPhone) {
      return fail("أدخل رقم الزبون");
    }

    if (!cleanAddress) {
      return fail("أدخل موقع الزبون بصيغة كتابة");
    }

    if (!coords.latitude && !cleanMapsUrl) {
      return fail(
        "ألصق رابط Google Maps أو حدّد نقطة على الخريطة لموقع الزبون"
      );
    }

    const customer = {
      id: store.nextIds.customer++,
      name: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      mapsUrl: cleanMapsUrl,
      latitude: coords.latitude,
      longitude: coords.longitude,
      created_at: new Date().toISOString(),
    };

    store.customers.unshift(customer);
    await saveOps(store);
    return { ok: true, status: 201, data: { success: true, customer } };
  },

  async updateCustomer(
    id,
    { name, mapsUrl, latitude, longitude, phone, address }
  ) {
    const store = await syncOpsFromServer();
    const customer = store.customers.find(
      (item) => Number(item.id) === Number(id)
    );

    if (!customer) {
      return fail("الزبون غير موجود", 404);
    }

    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    const cleanAddress = String(address || "").trim();
    const cleanMapsUrl = String(mapsUrl || "").trim();
    const coords = resolveCustomerCoords({
      mapsUrl: cleanMapsUrl,
      latitude,
      longitude,
    });

    if (!cleanName) {
      return fail("أدخل اسم الزبون");
    }

    if (!cleanPhone) {
      return fail("أدخل رقم الزبون");
    }

    if (!cleanAddress) {
      return fail("أدخل موقع الزبون بصيغة كتابة");
    }

    if (!coords.latitude && !cleanMapsUrl) {
      return fail(
        "ألصق رابط Google Maps أو حدّد نقطة على الخريطة لموقع الزبون"
      );
    }

    customer.name = cleanName;
    customer.phone = cleanPhone;
    customer.address = cleanAddress;
    customer.mapsUrl = cleanMapsUrl;
    customer.latitude = coords.latitude;
    customer.longitude = coords.longitude;
    customer.updated_at = new Date().toISOString();

    await saveOps(store);
    return ok({ message: "تم تحديث الزبون", customer });
  },

  async deleteCustomer(id) {
    const store = await syncOpsFromServer();
    store.customers = store.customers.filter(
      (item) => Number(item.id) !== Number(id)
    );
    await saveOps(store);
    return ok({ message: "تم حذف الزبون" });
  },

  async listOrders({ day = "today", agentId } = {}) {
    const store = await syncOpsFromServer();
    const key =
      day === "yesterday"
        ? todayKey(new Date(Date.now() - 86400000))
        : todayKey();

    let orders = store.orders.filter((order) => order.day === key);

    if (agentId) {
      orders = orders.filter(
        (order) =>
          Number(order.agent_id) === Number(agentId) &&
          order.status !== "cancelled"
      );
    }

    // Enrich older orders with customer coordinates/address if missing.
    orders = orders.map((order) => {
      const customer = store.customers.find(
        (item) => Number(item.id) === Number(order.customer_id)
      );
      if (!customer) return order;

      const lat = Number(order.latitude);
      const lng = Number(order.longitude);
      const hasPoint = isValidCoords(lat, lng);
      const customerLat = Number(customer.latitude);
      const customerLng = Number(customer.longitude);
      const customerHasPoint = isValidCoords(customerLat, customerLng);

      return {
        ...order,
        customer_phone: order.customer_phone || customer.phone || "",
        customer_address: order.customer_address || customer.address || "",
        customer_maps_url: order.customer_maps_url || customer.mapsUrl || "",
        latitude: hasPoint ? lat : customerHasPoint ? customerLat : null,
        longitude: hasPoint ? lng : customerHasPoint ? customerLng : null,
      };
    });

    return ok({ orders, day: key });
  },

  async createOrder({
    agentId,
    customerId,
    customerName,
    amount,
    paid,
    remaining,
    priority,
  }) {
    const store = await syncOpsFromServer();
    const agent = store.agents.find(
      (item) => Number(item.id) === Number(agentId)
    );
    const customer = store.customers.find(
      (item) => Number(item.id) === Number(customerId)
    );

    if (!agent) {
      return fail("اختر المندوب");
    }

    const name = customer?.name || String(customerName || "").trim();
    if (!name) {
      return fail("اختر أو اكتب اسم الزبون");
    }

    if (!customer?.id && !String(customerId || "").trim()) {
      return fail("اختر الزبون من نتائج البحث");
    }

    const lat = Number(customer?.latitude);
    const lng = Number(customer?.longitude);
    const hasCoords = isValidCoords(lat, lng);

    const total = Number(amount) || 0;
    const paidValue = Number(paid);
    const remainingValue = Number(remaining);
    const paidAmount = Number.isFinite(paidValue) ? paidValue : 0;
    const remainingAmount = Number.isFinite(remainingValue)
      ? remainingValue
      : Math.max(0, total - paidAmount);

    const order = {
      id: store.nextIds.order++,
      agent_id: agent.id,
      agent_name: agent.name,
      customer_id: customer?.id || null,
      customer_name: name,
      customer_phone: customer?.phone || "",
      customer_address: customer?.address || "",
      customer_maps_url: customer?.mapsUrl || "",
      latitude: hasCoords ? lat : null,
      longitude: hasCoords ? lng : null,
      amount: total,
      paid: paidAmount,
      remaining: remainingAmount,
      priority: Number(priority) || 0,
      status: "registered",
      collected: false,
      customer_paid: false,
      day: todayKey(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    store.orders.unshift(order);
    await saveOps(store);
    return { ok: true, status: 201, data: { success: true, order } };
  },

  async updateOrder(
    orderId,
    { agentId, customerId, customerName, amount, paid, remaining, priority }
  ) {
    const store = await syncOpsFromServer();
    const order = store.orders.find(
      (item) => Number(item.id) === Number(orderId)
    );

    if (!order) {
      return fail("الطلب غير موجود", 404);
    }

    if (order.status === "cancelled") {
      return fail("لا يمكن تعديل طلب ملغى");
    }

    if (order.status === "delivered" || order.status === "returned") {
      return fail("لا يمكن تعديل طلب بعد التسليم أو الإرجاع");
    }

    const agent = store.agents.find(
      (item) => Number(item.id) === Number(agentId)
    );
    const customer = store.customers.find(
      (item) => Number(item.id) === Number(customerId)
    );

    if (!agent) {
      return fail("اختر المندوب");
    }

    const name = customer?.name || String(customerName || "").trim();
    if (!name) {
      return fail("اختر الزبون من نتائج البحث");
    }

    if (!customer?.id && !String(customerId || "").trim()) {
      return fail("اختر الزبون من نتائج البحث");
    }

    const lat = Number(customer?.latitude);
    const lng = Number(customer?.longitude);
    const hasCoords = isValidCoords(lat, lng);

    const total = Number(amount) || 0;
    const paidValue = Number(paid);
    const remainingValue = Number(remaining);
    const paidAmount = Number.isFinite(paidValue) ? paidValue : 0;
    const remainingAmount = Number.isFinite(remainingValue)
      ? remainingValue
      : Math.max(0, total - paidAmount);

    order.agent_id = agent.id;
    order.agent_name = agent.name;
    order.customer_id = customer?.id || null;
    order.customer_name = name;
    order.customer_phone = customer?.phone || "";
    order.customer_address = customer?.address || "";
    order.customer_maps_url = customer?.mapsUrl || "";
    order.latitude = hasCoords ? lat : null;
    order.longitude = hasCoords ? lng : null;
    order.amount = total;
    order.paid = paidAmount;
    order.remaining = remainingAmount;
    order.priority = Number(priority) || 0;
    order.updated_at = new Date().toISOString();

    // If reassigned while nearby, reset to registered so agent path refreshes.
    if (order.status === "nearby") {
      order.status = "registered";
    }

    await saveOps(store);
    return ok({ order, message: "تم تعديل الطلب" });
  },

  async cancelOrder(orderId) {
    const store = await syncOpsFromServer();
    const order = store.orders.find(
      (item) => Number(item.id) === Number(orderId)
    );

    if (!order) {
      return fail("الطلب غير موجود", 404);
    }

    if (order.status === "cancelled") {
      return fail("الطلب ملغى مسبقًا");
    }

    if (order.status === "delivered") {
      return fail("لا يمكن إلغاء طلب تم تسليمه");
    }

    order.status = "cancelled";
    order.cancelled_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();
    await saveOps(store);
    return ok({ order, message: "تم إلغاء الطلب" });
  },

  async updateOrderStatus(orderId, { status, amount, agentLocation }) {
    const store = await syncOpsFromServer();
    const order = store.orders.find(
      (item) => Number(item.id) === Number(orderId)
    );

    if (!order) {
      return fail("الطلب غير موجود", 404);
    }

    if (status === "delivered" || status === "returned") {
      if (
        !isValidCoords(order.latitude, order.longitude)
      ) {
        return fail("هذا الطلب بلا موقع زبون على الخريطة");
      }

      const agentLat = Number(agentLocation?.lat);
      const agentLng = Number(agentLocation?.lng);

      if (!Number.isFinite(agentLat) || !Number.isFinite(agentLng)) {
        return fail(
          "يجب تفعيل GPS والوصول إلى موقع الزبون قبل التسليم أو الإرجاع"
        );
      }

      const meters = distanceMeters(
        { lat: agentLat, lng: agentLng },
        { lat: Number(order.latitude), lng: Number(order.longitude) }
      );

      if (meters > DELIVERY_RADIUS_METERS) {
        return fail(
          `لا يمكن التسليم قبل الوصول لموقع الزبون. بعدك الآن ${Math.round(meters)}م (المسموح ≤ ${DELIVERY_RADIUS_METERS}م)`
        );
      }

      if (status === "delivered" && amount !== undefined) {
        order.amount = Number(amount) || 0;
      }

      order.completed_distance = Math.round(meters);
      order.completed_at = new Date().toISOString();
    }

    order.status = status;
    order.updated_at = new Date().toISOString();

    if (status === "delivered" || status === "returned") {
      if (!Array.isArray(store.notifications)) {
        store.notifications = [];
      }
      if (!store.nextIds) store.nextIds = {};
      if (!store.nextIds.notification) store.nextIds.notification = 1;

      const isDelivered = status === "delivered";
      store.notifications.unshift({
        id: store.nextIds.notification++,
        type: isDelivered ? "order_delivered" : "order_returned",
        title: isDelivered ? "تم تسليم طلب" : "طلب راجع",
        body: isDelivered
          ? `المندوب ${order.agent_name} سلّم طلب الزبون ${order.customer_name}`
          : `المندوب ${order.agent_name} سجّل راجع لطلب ${order.customer_name}`,
        order_id: order.id,
        agent_id: order.agent_id,
        agent_name: order.agent_name,
        customer_name: order.customer_name,
        amount: order.amount,
        created_at: new Date().toISOString(),
        read: false,
      });

      // Keep last 100 admin notifications
      store.notifications = store.notifications.slice(0, 100);
    }

    await saveOps(store);
    return ok({
      order,
      message:
        status === "delivered"
          ? "تم التسليم عند موقع الزبون"
          : status === "returned"
            ? "تم تسجيل الراجع عند موقع الزبون"
            : "تم تحديث الطلب",
    });
  },

  async markCustomerPaid(orderId) {
    const store = await syncOpsFromServer();
    const order = store.orders.find(
      (item) => Number(item.id) === Number(orderId)
    );

    if (!order) {
      return fail("الطلب غير موجود", 404);
    }

    order.customer_paid = true;
    order.customer_paid_at = new Date().toISOString();
    order.updated_at = new Date().toISOString();
    await saveOps(store);
    return ok({ order, message: "تم تسجيل استلام المبلغ من الزبون" });
  },

  async markOrderCollected(orderId) {
    const store = await syncOpsFromServer();
    const order = store.orders.find(
      (item) => Number(item.id) === Number(orderId)
    );

    if (!order) {
      return fail("الطلب غير موجود", 404);
    }

    order.collected = true;
    order.updated_at = new Date().toISOString();
    await saveOps(store);
    return ok({ order });
  },

  async clock({ personType, personId, personName, action, location, bypassGeo }) {
    const store = await syncOpsFromServer();
    const company = store.company;
    const allowBypass =
      Boolean(bypassGeo) || company.requireGeofence === false;

    let coords = location;
    const hasCoords =
      coords &&
      Number.isFinite(Number(coords.lat)) &&
      Number.isFinite(Number(coords.lng));

    if (!hasCoords) {
      if (!allowBypass) {
        return fail(
          "الموقع مطلوب للحضور. فعّل GPS أو أوقف التحقق الجغرافي من لوحة المدير"
        );
      }

      coords = {
        lat: company.lat,
        lng: company.lng,
        accuracy: 0,
        bypassed: true,
      };
    }

    const meters = distanceMeters(
      { lat: Number(coords.lat), lng: Number(coords.lng) },
      { lat: company.lat, lng: company.lng }
    );

    const accuracy = Number(coords.accuracy);
    const accuracyBuffer = Number.isFinite(accuracy)
      ? Math.min(Math.max(accuracy, 0), 150)
      : 50;
    const allowedRadius = Number(company.radiusMeters) + accuracyBuffer;
    const skippedGeo = Boolean(coords.bypassed) || company.requireGeofence === false;

    if (!skippedGeo && company.requireGeofence !== false && meters > allowedRadius) {
      return fail(
        `يجب الاقتراب من موقع الشركة. المسافة الحالية ${Math.round(meters)}م (المسموح ≈ ${Math.round(allowedRadius)}م)`
      );
    }

    const day = todayKey();
    let record = store.attendance.find(
      (item) =>
        item.day === day &&
        item.person_type === personType &&
        Number(item.person_id) === Number(personId)
    );

    if (!record) {
      record = {
        id: store.nextIds.attendance++,
        day,
        person_type: personType,
        person_id: personId,
        person_name: personName,
        check_in: null,
        check_out: null,
        check_in_distance: null,
        check_out_distance: null,
      };
      store.attendance.unshift(record);
    }

    const now = new Date().toISOString();

    if (action === "in") {
      if (record.check_in && !record.check_out) {
        return fail("مسجّل دخول مسبقًا");
      }
      record.check_in = now;
      record.check_out = null;
      record.check_in_distance = skippedGeo ? null : Math.round(meters);
      record.check_out_distance = null;
    } else {
      if (!record.check_in) {
        return fail("سجّل الدخول أولًا");
      }
      record.check_out = now;
      record.check_out_distance = skippedGeo ? null : Math.round(meters);
    }

    await saveOps(store);

    const distanceNote = skippedGeo
      ? "بدون GPS"
      : `المسافة ${Math.round(meters)}م`;

    return ok({
      attendance: record,
      message:
        action === "in"
          ? `تم تسجيل الدخول · ${distanceNote}`
          : `تم تسجيل الخروج · ${distanceNote}`,
    });
  },

  async getAttendance({ day = "today", month, months, personType } = {}) {
    const store = await syncOpsFromServer();
    let rows = store.attendance || [];

    if (months) {
      const count = Math.max(1, Number(months) || 2);
      const allowed = new Set();
      const now = new Date();

      for (let index = 0; index < count; index += 1) {
        const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
        const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
        allowed.add(value);
      }

      rows = rows.filter((item) =>
        allowed.has(String(item.day || "").slice(0, 7))
      );
    } else if (month) {
      const monthKey = String(month).slice(0, 7);
      rows = rows.filter((item) => String(item.day || "").startsWith(monthKey));
    } else if (day === "all") {
      // keep all rows
    } else if (day === "yesterday") {
      const key = todayKey(new Date(Date.now() - 86400000));
      rows = rows.filter((item) => item.day === key);
    } else if (day && day !== "today") {
      rows = rows.filter((item) => item.day === day);
    } else {
      const key = todayKey();
      rows = rows.filter((item) => item.day === key);
    }

    if (personType) {
      rows = rows.filter((item) => item.person_type === personType);
    }

    rows = [...rows].sort((a, b) => {
      const aTime = a.check_in ? new Date(a.check_in).getTime() : 0;
      const bTime = b.check_in ? new Date(b.check_in).getTime() : 0;
      return bTime - aTime;
    });

    return ok({
      attendance: rows,
      day: month || day,
      month: month || null,
      months: months || null,
    });
  },

  async updateAgentLocation({ agentId, agentName, lat, lng, accuracy }) {
    const nextLat = Number(lat);
    const nextLng = Number(lng);

    if (!agentId || !Number.isFinite(nextLat) || !Number.isFinite(nextLng)) {
      return fail("موقع المندوب غير صالح");
    }

    const entry = {
      agent_id: Number(agentId),
      agent_name: agentName || "مندوب",
      lat: nextLat,
      lng: nextLng,
      accuracy: Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
      updated_at: new Date().toISOString(),
    };

    // Dedicated live endpoint — avoids full-store race wiping GPS.
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(`${API_URL}/api/ops/agent-location`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: entry.agent_id,
          agentName: entry.agent_name,
          lat: entry.lat,
          lng: entry.lng,
          accuracy: entry.accuracy,
        }),
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timeout);

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const local = readLocalOps();
        const locations = Array.isArray(local.agentLocations)
          ? [...local.agentLocations]
          : [];
        const index = locations.findIndex(
          (item) => Number(item.agent_id) === Number(entry.agent_id)
        );
        const saved = data.location || entry;
        if (index >= 0) locations[index] = saved;
        else locations.unshift(saved);
        writeLocalOps({ ...local, agentLocations: locations });
        return ok({ location: saved });
      }
    } catch (error) {
      console.warn("agent-location endpoint failed, falling back:", error);
    }

    // Fallback: merge into full ops store
    return withOpsLock(async () => {
      const store = await syncOpsFromServer();
      const locations = Array.isArray(store.agentLocations)
        ? [...store.agentLocations]
        : [];
      const index = locations.findIndex(
        (item) => Number(item.agent_id) === Number(agentId)
      );

      if (index >= 0) locations[index] = entry;
      else locations.unshift(entry);

      store.agentLocations = locations;
      await saveOps(store);
      return ok({ location: entry });
    });
  },

  async listAgentLocations({ maxAgeMinutes = 120 } = {}) {
    // Prefer lightweight endpoint so admin map polls without heavy sync races.
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(
        `${API_URL}/api/ops/agent-locations?maxAgeMinutes=${encodeURIComponent(
          maxAgeMinutes
        )}&_=${Date.now()}`,
        {
          signal: controller.signal,
          cache: "no-store",
        }
      );
      clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json();
        return ok({ locations: data.locations || [] });
      }
    } catch (error) {
      console.warn("agent-locations endpoint failed, falling back:", error);
    }

    const store = await syncOpsFromServer();
    const maxAgeMs = Math.max(1, Number(maxAgeMinutes) || 120) * 60 * 1000;
    const now = Date.now();

    const locations = (store.agentLocations || [])
      .filter((item) => {
        const updated = item.updated_at
          ? new Date(item.updated_at).getTime()
          : 0;
        return Number.isFinite(updated) && now - updated <= maxAgeMs;
      })
      .sort((a, b) => {
        const aTime = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const bTime = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return bTime - aTime;
      });

    return ok({ locations });
  },

  async getStats() {
    const store = await syncOpsFromServer();
    const day = todayKey();
    const todayOrders = store.orders.filter((order) => order.day === day);
    const now = Date.now();
    const onlineMs = 5 * 60 * 1000;
    const liveMs = 30 * 60 * 1000;

    const liveEntries = (store.agentLocations || [])
      .filter((item) => {
        const updated = item.updated_at
          ? new Date(item.updated_at).getTime()
          : 0;
        return Number.isFinite(updated) && now - updated <= liveMs;
      })
      .map((item) => {
        const updated = item.updated_at
          ? new Date(item.updated_at).getTime()
          : 0;
        return {
          agent_id: item.agent_id,
          agent_name: item.agent_name,
          lat: item.lat,
          lng: item.lng,
          updated_at: item.updated_at,
          online: now - updated <= onlineMs,
        };
      })
      .sort((a, b) => {
        const aTime = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const bTime = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return bTime - aTime;
      });

    const onlineAgents = liveEntries.filter((item) => item.online);

    return ok({
      stats: {
        agents: store.agents.length,
        employees: store.employees.length,
        customers: store.customers.length,
        orders_today: todayOrders.length,
        delivered_today: todayOrders.filter((o) => o.status === "delivered")
          .length,
        returned_today: todayOrders.filter((o) => o.status === "returned")
          .length,
        live_agents: liveEntries.length,
        online_agents: onlineAgents.length,
        online_names: onlineAgents.map((item) => item.agent_name),
        connected_agents: liveEntries,
      },
    });
  },

  async listNotifications({ unreadOnly = false } = {}) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(
        `${API_URL}/api/ops/notifications?unreadOnly=${
          unreadOnly ? "1" : "0"
        }&_=${Date.now()}`,
        { signal: controller.signal, cache: "no-store" }
      );
      clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json();
        return ok({
          notifications: data.notifications || [],
          unreadCount: data.unreadCount || 0,
        });
      }
    } catch (error) {
      console.warn("notifications endpoint failed, falling back:", error);
    }

    const store = await syncOpsFromServer();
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
    return ok({
      notifications: notifications.slice(0, 50),
      unreadCount: notifications.filter((item) => !item.read).length,
    });
  },

  async markNotificationsRead({ ids = [], all = false } = {}) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(`${API_URL}/api/ops/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, all }),
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json();
        return ok({
          message: data.message || "تم",
          unreadCount: data.unreadCount || 0,
        });
      }
    } catch (error) {
      console.warn("mark notifications failed, falling back:", error);
    }

    return withOpsLock(async () => {
      const store = await syncOpsFromServer();
      if (!Array.isArray(store.notifications)) store.notifications = [];
      const idSet = new Set((ids || []).map((id) => Number(id)));
      store.notifications = store.notifications.map((item) => {
        if (all || idSet.has(Number(item.id))) {
          return { ...item, read: true };
        }
        return item;
      });
      await saveOps(store);
      return ok({
        message: "تم تحديث الإشعارات",
        unreadCount: store.notifications.filter((item) => !item.read).length,
      });
    });
  },

  distanceMeters,
};
