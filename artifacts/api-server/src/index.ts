import app from "./app";
import { logger } from "./lib/logger";
import { runtimePort } from "./lib/runtimePort";

const port = runtimePort(process.env["PORT"]);

app.listen({ port, host: "0.0.0.0" }, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
