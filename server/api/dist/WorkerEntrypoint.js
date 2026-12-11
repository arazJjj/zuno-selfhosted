// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  startWorkerMain
} from "./chunk-DASATRMK.js";
import "./chunk-XM2HIAIH.js";
import "./chunk-CQT27FSA.js";
import {
  Config
} from "./chunk-7XF6SOFP.js";
import {
  Logger
} from "./chunk-5II7ZW6K.js";
import "./chunk-5J3IAFZI.js";
import "./chunk-6GIDD5IC.js";
import "./chunk-LLMG2IVY.js";
import "./chunk-RY7CJX4Z.js";
import "./chunk-OPUNIZ2U.js";
import "./chunk-G6Q2622G.js";
import "./chunk-FYLWMNLB.js";
import "./chunk-3EKAULY3.js";
import "./chunk-KKLWGJVN.js";
import "./chunk-EJ75TZL5.js";
import "./chunk-ZZ74RPT6.js";
import "./chunk-3RAR63KI.js";
import "./chunk-YMIMDJVJ.js";
import "./chunk-PGW2KRKB.js";
import "./chunk-2HDP64DA.js";
import "./chunk-774BDZSM.js";
import "./chunk-6IB764HS.js";
import "./chunk-IOC5D3EV.js";
import "./chunk-KXELTXH2.js";
import "./chunk-RLG2XGSL.js";
import "./chunk-QC7CXY3L.js";
import {
  initializeConfig
} from "./chunk-M6QTSQZG.js";
import {
  initializeLogger
} from "./chunk-WJVBI6XD.js";
import "./chunk-4AP4EIL2.js";

// src/WorkerEntrypoint.ts
initializeConfig(Config);
initializeLogger(Logger);
startWorkerMain().catch((error) => {
  Logger.fatal({ error }, "Failed to start Zuno API worker");
  process.exit(1);
});
//# sourceMappingURL=WorkerEntrypoint.js.map
