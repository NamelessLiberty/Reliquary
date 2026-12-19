import {
  ansiColorFormatter,
  configure,
  getConsoleSink,
  getLogger,
} from "@logtape/logtape";
import appConfig from "../../reliquary.json";
import { app } from "./app";

export { app };

await configure({
  sinks: {
    console: getConsoleSink({ formatter: ansiColorFormatter }),
  },
  loggers: [
    {
      category: ["logtape", "meta"],
      sinks: ["console"],
      lowestLevel: "warning",
    },
    {
      category: ["reliquary"],
      sinks: ["console"],
      lowestLevel: "info",
    },
  ],
});

const logger = getLogger(["reliquary"]);
const port = appConfig.elysia.port;

app.listen(port);

const baseUrl =
  app.server?.url?.toString().replace(/\/$/, "") ?? "http://localhost:" + port;
logger.info("Elysia started on " + baseUrl);
logger.info("Loaded " + app.routes.length + " routes");
logger.info("OpenAPI available at " + baseUrl + "/openapi");
