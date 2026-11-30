import { Mastra } from "@mastra/core";
import { LibSQLStore } from "@mastra/libsql";
import { VercelDeployer } from "@mastra/deployer-vercel";
import { contohWorkflow } from "./workflows/workflow";
import { csWorkflow } from "./workflows/cs-workflow";
import { agenKlasifikasi } from "./agents/agen-klasifikasi";
import { chatRoutes } from "./web/chat-routes";
import { middlewareServer } from "./web/keamanan-server";
import { DB_URL, DB_TOKEN } from "./storage/db";

export const mastra = new Mastra({
  workflows: { contohWorkflow, csWorkflow },
  agents: { agenKlasifikasi },
  // Storage Mastra (run yang menunggu OTP) memakai database yang sama dengan data nasabah
  storage: new LibSQLStore({ id: "mastra-storage", url: DB_URL, authToken: DB_TOKEN }),
  server: {
    apiRoutes: chatRoutes,
    middleware: middlewareServer,
  },
  // Dipakai saat build di Vercel. Tidak berpengaruh ke npm run dev.
  deployer: new VercelDeployer({ maxDuration: 60 }),
});
