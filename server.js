const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");
const { createUser, getUsers, isVercel, saveUser } = require("./lib/storage");

const scrypt = promisify(crypto.scrypt);
const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const sessions = new Map();
const SESSION_MAX_AGE = 1000 * 60 * 60 * 12;

async function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt}:${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const derivedKey = await scrypt(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  return expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey);
}

function publicUser(user) {
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

function sendJson(response, status, data, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers
  });
  response.end(JSON.stringify(data));
}

function readBody(request) {
  if (request.body !== undefined) {
    if (typeof request.body === "string") {
      try {
        return Promise.resolve(JSON.parse(request.body || "{}"));
      } catch {
        return Promise.reject(Object.assign(new Error("Invalid JSON"), { status: 400 }));
      }
    }
    return Promise.resolve(request.body || {});
  }
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 16_384) {
        reject(Object.assign(new Error("Request body is too large"), { status: 413 }));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function getSession(request) {
  const cookie = request.headers.cookie || "";
  const token = cookie.match(/(?:^|;\s*)sid=([A-Za-z0-9_.-]+)/)?.[1];
  if (!token) return null;
  if (isVercel()) {
    const [payload, signature] = token.split(".");
    const secret = process.env.SESSION_SECRET ||
      process.env.KV_REST_API_TOKEN ||
      process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!secret || !payload || !signature) return null;
    const expected = crypto.createHmac("sha256", secret).update(payload).digest();
    let actual;
    try {
      actual = Buffer.from(signature, "hex");
    } catch {
      return null;
    }
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    try {
      const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      return session.expiresAt > Date.now() ? { token, ...session } : null;
    } catch {
      return null;
    }
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_MAX_AGE;
  return { token, ...session };
}

function setSession(response, user) {
  const session = {
    userId: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
    expiresAt: Date.now() + SESSION_MAX_AGE
  };
  let token;
  if (isVercel()) {
    const secret = process.env.SESSION_SECRET ||
      process.env.KV_REST_API_TOKEN ||
      process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!secret) {
      const error = new Error("Session signing is not configured.");
      error.status = 503;
      throw error;
    }
    const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
    const signature = crypto.createHmac("sha256", secret).update(payload).digest("hex");
    token = `${payload}.${signature}`;
  } else {
    token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, session);
  }
  const secure = process.env.NODE_ENV === "production" || isVercel() ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE / 1000}${secure}`
  );
}

function clearSession(response, token) {
  if (token) sessions.delete(token);
  response.setHeader("Set-Cookie", "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
}

function validateEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getAdminCredentials() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (isVercel() && (!email || !password)) {
    const error = new Error("Admin sign-in is not configured. Set ADMIN_EMAIL and ADMIN_PASSWORD in the Vercel project settings.");
    error.status = 503;
    throw error;
  }
  return {
    email: email || "isha@gmail.com",
    password: password || "Isha@123"
  };
}

function safeStringEqual(value, expected) {
  const valueBuffer = Buffer.from(value, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  return valueBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(valueBuffer, expectedBuffer);
}

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || "isha@gmail.com").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "Isha@123";
  await createUser({
    id: crypto.randomUUID(),
    name: "Hackathon Admin",
    email,
    passwordHash: await hashPassword(password),
    role: "admin",
    status: "approved",
    createdAt: new Date().toISOString()
  });
}

async function handleApi(request, response, url) {
  const session = getSession(request);
  let users;
  const loadUsers = async () => {
    if (!users) users = await getUsers();
    return users;
  };
  const getSessionUser = async () => {
    if (!session) return {};
    if (session.role === "admin") {
      return {
        session,
        user: {
          id: session.userId,
          name: session.name || "Hackathon Admin",
          email: session.email,
          role: "admin",
          status: "approved"
        }
      };
    }
    const accounts = await loadUsers();
    return {
      session,
      user: accounts.find((item) => item.id === session.userId)
    };
  };

  if (request.method === "GET" && url.pathname === "/api/session") {
    const { user } = await getSessionUser();
    return sendJson(response, 200, { user: user ? publicUser(user) : null });
  }

  if (request.method === "POST" && url.pathname === "/api/logout") {
    clearSession(response, session?.token);
    return sendJson(response, 200, { message: "Signed out." });
  }

  if (request.method === "POST" && url.pathname === "/api/login") {
    const body = await readBody(request);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const adminCredentials = getAdminCredentials();

    if (email === adminCredentials.email) {
      if (!safeStringEqual(password, adminCredentials.password)) {
        return sendJson(response, 401, { error: "Email or password is incorrect." });
      }
      const admin = {
        id: `admin:${adminCredentials.email}`,
        name: "Hackathon Admin",
        email: adminCredentials.email,
        role: "admin",
        status: "approved"
      };
      setSession(response, admin);
      return sendJson(response, 200, { user: publicUser(admin) });
    }

    const accounts = await loadUsers();
    const account = accounts.find((item) => item.email === email);
    if (!account || !(await verifyPassword(password, account.passwordHash))) {
      return sendJson(response, 401, { error: "Email or password is incorrect." });
    }
    if (account.role === "participant" && account.status !== "approved") {
      const message = account.status === "rejected"
        ? "Your registration was not approved. Please contact the event team."
        : "Your registration is awaiting admin approval.";
      return sendJson(response, 403, { error: message, status: account.status });
    }
    setSession(response, account);
    return sendJson(response, 200, { user: publicUser(account) });
  }

  if (request.method === "POST" && url.pathname === "/api/register") {
    const body = await readBody(request);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const teamName = typeof body.teamName === "string" ? body.teamName.trim() : "";
    const projectIdea = typeof body.projectIdea === "string" ? body.projectIdea.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (name.length < 2 || name.length > 80) {
      return sendJson(response, 400, { error: "Enter a name between 2 and 80 characters." });
    }
    if (!validateEmail(email) || email.length > 254) {
      return sendJson(response, 400, { error: "Enter a valid email address." });
    }
    if (teamName.length < 2 || teamName.length > 80) {
      return sendJson(response, 400, { error: "Enter a team name between 2 and 80 characters." });
    }
    if (projectIdea.length < 10 || projectIdea.length > 500) {
      return sendJson(response, 400, { error: "Describe your idea in 10 to 500 characters." });
    }
    if (password.length < 8 || password.length > 128) {
      return sendJson(response, 400, { error: "Your password must be at least 8 characters." });
    }
    const participant = {
      id: crypto.randomUUID(),
      name,
      email,
      teamName,
      projectIdea,
      passwordHash: await hashPassword(password),
      role: "participant",
      status: "pending",
      createdAt: new Date().toISOString()
    };
    if (!(await createUser(participant))) {
      return sendJson(response, 409, { error: "An account with this email already exists." });
    }
    return sendJson(response, 201, {
      message: "Registration received. An admin must approve your account before you can access the dashboard.",
      user: publicUser(participant)
    });
  }

  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    const { user } = await getSessionUser();
    if (!user || user.role !== "participant") {
      return sendJson(response, 401, { error: "Sign in as an approved participant to continue." });
    }
    if (user.status !== "approved") {
      return sendJson(response, 403, { error: "Your registration is awaiting approval." });
    }
    return sendJson(response, 200, { user: publicUser(user) });
  }

  if (
    url.pathname === "/api/admin/participants" ||
    /^\/api\/admin\/participants\/[a-f0-9-]+\/approval$/.test(url.pathname)
  ) {
    const { user } = await getSessionUser();
    if (!user || user.role !== "admin") {
      return sendJson(response, 403, { error: "Admin access required." });
    }
    if (request.method === "GET") {
      const participants = (await loadUsers())
        .filter((item) => item.role === "participant")
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(publicUser);
      return sendJson(response, 200, { participants });
    }

    const match = url.pathname.match(/^\/api\/admin\/participants\/([a-f0-9-]+)\/approval$/);
    if (request.method === "PATCH" && match) {
      const body = await readBody(request);
      if (!["approved", "rejected", "pending"].includes(body.status)) {
        return sendJson(response, 400, { error: "Choose an approval status." });
      }
      const participant = (await loadUsers()).find((item) => item.id === match[1] && item.role === "participant");
      if (!participant) return sendJson(response, 404, { error: "Participant not found." });
      participant.status = body.status;
      if (!(await saveUser(participant))) {
        return sendJson(response, 404, { error: "Participant not found." });
      }
      return sendJson(response, 200, { participant: publicUser(participant) });
    }
  }

  return sendJson(response, 404, { error: "Not found." });
}

function serveStatic(request, response, url) {
  const requestedPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = path.resolve(PUBLIC_DIR, `.${requestedPath}`);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  fs.readFile(filePath, (error, contents) => {
    if (error) {
      response.writeHead(error.code === "ENOENT" ? 404 : 500);
      return response.end("Not found");
    }
    const contentType = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".svg": "image/svg+xml"
    }[path.extname(filePath)] || "application/octet-stream";
    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-cache"
    });
    response.end(contents);
  });
}

async function start() {
  await seedAdmin();
  const server = http.createServer(async (request, response) => {
    setSecurityHeaders(response);

    let url;
    try {
      url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url);
      } else if (request.method === "GET" || request.method === "HEAD") {
        serveStatic(request, response, url);
      } else {
        sendJson(response, 405, { error: "Method not allowed." });
      }
    } catch (error) {
      if (response.headersSent || response.destroyed) return;
      sendJson(response, error.status || 500, {
        error: error.status ? error.message : "Something went wrong. Please try again."
      });
      if (!error.status) console.error(error);
    }
  });
  server.listen(PORT, () => {
    console.log(`Hackathon portal ready at http://localhost:${PORT}`);
  });
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'");
}

module.exports = { handleApi, sendJson, setSecurityHeaders };

if (require.main === module) {
  start().catch((error) => {
    console.error("Could not start the hackathon portal:", error);
    process.exitCode = 1;
  });
}
