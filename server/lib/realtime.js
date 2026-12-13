const { Server } = require("socket.io");

let socketServer = null;

function createRealtimeServer(httpServer, allowedOrigins) {
  const allowed = new Set(allowedOrigins);
  const io = new Server(httpServer, {
    transports: ["websocket"],
    cors: { origin: allowedOrigins, credentials: true },
    allowRequest(request, callback) {
      const origin = request.headers.origin;
      callback(null, !origin || allowed.has(origin));
    },
  });

  socketServer = io;
  io.on("close", () => {
    if (socketServer === io) socketServer = null;
  });
  return io;
}

function publishLibraryActivity({ action, resource, id, title }) {
  if (!socketServer) return false;

  socketServer.emit("library:activity", {
    action,
    resource,
    id: String(id),
    title: String(title || "Catalog item").slice(0, 200),
    occurredAt: new Date().toISOString(),
  });
  return true;
}

module.exports = { createRealtimeServer, publishLibraryActivity };
