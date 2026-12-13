function respondRouteError(res, error, fallbackStatus = 500) {
  const status = error?.code === 11000
    ? 409
    : ["CastError", "ValidationError"].includes(error?.name)
      ? 400
      : fallbackStatus;
  const message = status === 409
    ? "A record with that identifier already exists."
    : error?.name === "CastError"
      ? "The requested record identifier is invalid."
      : error?.name === "ValidationError"
        ? "The submitted record is invalid."
        : status >= 500
          ? "The server could not complete this request."
          : "The request could not be processed.";
  return res.status(status).json({ message });
}

module.exports = { respondRouteError };
