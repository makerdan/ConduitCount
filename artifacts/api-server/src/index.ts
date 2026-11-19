import app from "./app";
import { logger } from "./lib/logger";
import { runtimePort } from "./lib/runtimePort";
import { startYardMapCleanup } from "./lib/yardMapCleanup";

const port = runtimePort(process.env["PORT"]);

app.listen({ port, host: "0.0.0.0" }, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  // Development previews can share the bucket. Never sweep from a preview.
  if (process.env.REPLIT_DEPLOYMENT === "1") startYardMapCleanup();
});
