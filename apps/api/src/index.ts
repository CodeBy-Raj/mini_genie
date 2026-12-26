import "dotenv/config";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { startOrderSimulator } from "./services/simulator.js";

export const app = createApp();

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, () => {
    console.log(`Twiggy Genie API listening on http://localhost:${port}`);
    startOrderSimulator();
  });
}
