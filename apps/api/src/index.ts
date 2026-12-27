import http from "node:http";
import { logger } from "@repo/logger";
import { startWorker } from "@repo/services/jobs/queue";
import { enqueueMissingWatches, watchJobHandlers } from "@repo/services/webhooks/watch-job";
import { app as expressApplication } from "./server";

import { env } from "./env";

async function init() {
  try {
    const server = http.createServer(expressApplication);
    const PORT: number = env.PORT ? +env.PORT : 8000;
    server.listen(PORT, () => {
      logger.info(`http server is running on PORT ${PORT}`);
    });

    const stopWorker = startWorker(watchJobHandlers);
    enqueueMissingWatches().catch((err) => logger.error(`Could not queue watch renewals: ${err}`));

    // Docker sends SIGTERM on deploy: let the current job and open requests finish.
    process.once("SIGTERM", async () => {
      await Promise.all([stopWorker(), new Promise((resolve) => server.close(resolve))]);
      process.exit(0);
    });
  } catch (err) {
    logger.error(`Error creating http server`, { err });
    process.exit(1);
  }
}

init();
