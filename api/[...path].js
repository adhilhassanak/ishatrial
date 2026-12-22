const { handleApi, sendJson, setSecurityHeaders } = require("../server");

module.exports = async function handler(request, response) {
  setSecurityHeaders(response);
  try {
    const url = new URL(request.url, `https://${request.headers.host || "localhost"}`);
    if (!url.pathname.startsWith("/api/")) {
      return sendJson(response, 404, { error: "Not found." });
    }
    await handleApi(request, response, url);
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    sendJson(response, error.status || 500, {
      error: error.status ? error.message : "Something went wrong. Please try again."
    });
    if (!error.status) console.error(error);
  }
};
