import express from "express";
import cors from "cors";
import sandboxRoutes from "./routes/sandboxRoutes.js";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString("utf8");
    },
  })
);

app.get("/api/health", (_req, res) => {
  res.json({
    service: "perfect-ease-mint-by-omni-sandbox",
    mode: "simulated-bcb-dpp-2.0",
    aiEnabled: false,
    status: "ok",
  });
});

app.use("/api", sandboxRoutes);

app.listen(PORT, () => {
  console.log(`Sandbox API listening on http://localhost:${PORT}`);
});
