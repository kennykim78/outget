// Cases 3/4 of compliance-scan.cases.mjs (split so that they run in parallel).
globalThis.__complianceScanShard = { index: 2, total: 4 };
await import('./compliance-scan.cases.mjs');
