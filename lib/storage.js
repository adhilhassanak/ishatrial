const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const USERS_KEY = "startathon:users";
const EMAILS_KEY = "startathon:emails";

function isVercel() {
  return process.env.VERCEL === "1";
}

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    const error = new Error("Participant storage is not configured. Add the Upstash Redis REST URL and token to the Vercel project environment variables.");
    error.status = 503;
    throw error;
  }
  return { url: url.replace(/\/+$/, ""), token };
}

async function redisCommand(...command) {
  const { url, token } = getRedisConfig();
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(command)
    });
  } catch (cause) {
    const error = new Error("Participant storage is temporarily unavailable.");
    error.status = 503;
    error.cause = cause;
    throw error;
  }
  if (!response.ok) {
    const error = new Error("Participant storage rejected a request. Check the Upstash Redis REST credentials.");
    error.status = 503;
    throw error;
  }
  const result = await response.json();
  if (result.error) {
    const error = new Error("Participant storage rejected a request. Check the Upstash Redis REST credentials.");
    error.status = 503;
    throw error;
  }
  return result.result;
}

function readLocalUsers() {
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function writeLocalUsers(users) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempFile = `${USERS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(users, null, 2), { mode: 0o600 });
  fs.renameSync(tempFile, USERS_FILE);
}

async function getUsers() {
  if (!isVercel()) return readLocalUsers();
  const entries = await redisCommand("HGETALL", USERS_KEY);
  if (!Array.isArray(entries)) return [];
  const users = [];
  for (let index = 1; index < entries.length; index += 2) {
    users.push(JSON.parse(entries[index]));
  }
  return users;
}

async function createUser(user) {
  if (!isVercel()) {
    const users = readLocalUsers();
    if (users.some((item) => item.email === user.email)) return false;
    users.push(user);
    writeLocalUsers(users);
    return true;
  }

  const inserted = await redisCommand("HSETNX", EMAILS_KEY, user.email, user.id);
  if (inserted !== 1) return false;
  try {
    await redisCommand("HSET", USERS_KEY, user.id, JSON.stringify(user));
  } catch (error) {
    await redisCommand("HDEL", EMAILS_KEY, user.email);
    throw error;
  }
  return true;
}

async function saveUser(user) {
  if (!isVercel()) {
    const users = readLocalUsers();
    const index = users.findIndex((item) => item.id === user.id);
    if (index < 0) return false;
    users[index] = user;
    writeLocalUsers(users);
    return true;
  }
  const updated = await redisCommand("HSET", USERS_KEY, user.id, JSON.stringify(user));
  return updated === 0 || updated === 1;
}

module.exports = { createUser, getUsers, isVercel, saveUser };
