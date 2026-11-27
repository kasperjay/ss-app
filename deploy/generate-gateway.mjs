import { readFileSync, writeFileSync } from "node:fs";

const [manifestPath, outputPath] = process.argv.slice(2);
if (!manifestPath || !outputPath) throw new Error("Provide the server action manifest and gateway output path");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const allowedNames = new Set([
  "submitFeedback",
  "submitRating",
  "approveMixForMastering",
  "submitPaymentNotice",
]);
const actions = Object.entries(manifest.node ?? {}).filter(([, action]) => {
  const portalAction = action.filename === "src/app/portal/[token]/actions.ts" && allowedNames.has(action.exportedName);
  const inlineFeedback = action.filename === "src/app/portal/[token]/page.tsx" && action.exportedName === "$$RSC_SERVER_ACTION_0";
  return portalAction || inlineFeedback;
});
const names = new Set(actions.map(([, action]) => action.exportedName));
if (actions.length !== 5 || [...allowedNames, "$$RSC_SERVER_ACTION_0"].some((name) => !names.has(name))) {
  throw new Error("Portal action list changed; review the build before opening the gateway");
}
if (actions.some(([, action]) => Object.keys(action.workers ?? {}).some((route) => !route.startsWith("app/portal/[token]/")))) {
  throw new Error("A portal action is also used by a private route");
}

const actionMap = actions.map(([id]) => `    "${id}" 1;`).join("\n");
const config = `# Generated from the production build. Only client portal actions can use POST.
map $http_next_action $client_action_allowed {
    default 0;
${actionMap}
}
map "$request_method:$client_action_allowed" $portal_page_allowed {
    default 0;
    "GET:0" 1;
    "HEAD:0" 1;
    "POST:1" 1;
}
map $request_method $read_only_allowed {
    default 0;
    GET 1;
    HEAD 1;
}
server {
    listen 8080;
    server_name _;
    client_max_body_size 1m;
    add_header X-Content-Type-Options nosniff always;

    location /portal/ {
        if ($portal_page_allowed = 0) { return 403; }
        proxy_pass http://app:3000;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location /api/portal/ {
        if ($read_only_allowed = 0) { return 403; }
        proxy_pass http://app:3000;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
    }
    location /_next/static/ {
        if ($read_only_allowed = 0) { return 403; }
        proxy_pass http://app:3000;
        proxy_set_header Host $http_host;
    }
    location = /favicon.ico {
        if ($read_only_allowed = 0) { return 403; }
        proxy_pass http://app:3000;
        proxy_set_header Host $http_host;
    }
    location / { return 404; }
}
`;
writeFileSync(outputPath, config, { mode: 0o644 });
console.log(`Gateway configured for ${actions.length} client portal actions`);
