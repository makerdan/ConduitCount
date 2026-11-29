import app from "./app";
import { logger } from "./lib/logger";
import { runtimePort } from "./lib/runtimePort";
import { startYardMapCleanup } from "./lib/yardMapCleanup";
import { initializeAccountRollout } from "./lib/accountLifecycle";

const port = runtimePort(process.env["PORT"]);

// Persist the cutoff once before serving protected requests. Missing schema/store
// is a startup failure, never a temporary all-users-allowed rollout.
initializeAccountRollout().then(() => app.listen({ port, host: "0.0.0.0" }, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  // Development previews can share the bucket. Never sweep from a preview.
  if (process.env.REPLIT_DEPLOYMENT === "1") startYardMapCleanup();
})).catch(err => {
  logger.error({ err }, "Account access rollout initialization failed");
  process.exit(1);
});
