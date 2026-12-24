import { config } from "zod/v4/core";

// Avoid Zod's new Function capability probe under the dashboard's strict CSP.
config({ jitless: true });
