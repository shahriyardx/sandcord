// Checks our answers against Discord's official API file (github.com/discord/discord-api-spec, MIT).
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import spec from "./discord-openapi.json";

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
for (const f of ["int32", "int64", "snowflake", "double", "nonce", "uri"]) {
  ajv.addFormat(f, true);
}
// The file lacks type 1 (a forward), but the documentation has it.
(spec as any).components.schemas.MessageReferenceType.oneOf.push({ const: 1 });
// The same for these features.
for (const name of ["ENHANCED_ROLE_COLORS", "GUILD_TAGS"]) {
  (spec as any).components.schemas.GuildFeatures.oneOf.push({ const: name });
}
// The file says nothing about these two parts, so each other part would fit them too.
for (const [name, type] of [
  ["CollapsibleComponentResponse", 24],
  ["OverflowMenuComponentResponse", 25],
] as const) {
  (spec as any).components.schemas[name] = {
    type: "object",
    required: ["type", "id"],
    properties: { type: { const: type } },
  };
}
ajv.addSchema({ $id: "discord", ...(spec as object) });

export const routes = Object.entries(spec.paths as Record<string, Record<string, any>>).flatMap(
  ([path, methods]) =>
    Object.keys(methods)
      .filter((m) => m !== "parameters")
      .map((m) => ({
        method: m.toUpperCase(),
        path,
        literal: path.split("/").filter((x) => !x.startsWith("{")).length,
        match: new RegExp(`^${path.replace(/[.]/g, "\\.").replace(/\{[^}]+\}/g, "[^/]+")}$`),
      })),
);

/** Gives a list of problems. An empty list means that the answer has Discord's shape. */
export function check(method: string, path: string, status: number, body: unknown): string[] {
  const route = routes
    .filter((r) => r.method === method && r.match.test(path.split("?")[0]!))
    .sort((a, b) => b.literal - a.literal)[0];
  if (!route && /\/skus$/.test(path)) {
    return []; // In the documentation, but not in the file.
  }
  if (!route) {
    return [`Discord has no ${method} ${path}`];
  }
  const responses = (spec.paths as any)[route.path][method.toLowerCase()].responses;
  if (!responses[status]) {
    return [
      `${method} ${route.path} must not give ${status}, only ${Object.keys(responses).join(", ")}`,
    ];
  }
  if (!responses[status].content) {
    return body === null ? [] : [`${method} ${route.path} must have no body`];
  }
  const key = [
    "paths",
    route.path,
    method.toLowerCase(),
    "responses",
    String(status),
    "content",
    "application/json",
    "schema",
  ]
    .map((k) => encodeURIComponent(k.replace(/~/g, "~0").replace(/\//g, "~1")))
    .join("/");
  const ok = ajv.validate({ $ref: `discord#/${key}` }, body);
  return ok
    ? []
    : [
        ...new Set(
          ajv.errors!.map(
            (e) =>
              `${method} ${route.path} ${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`,
          ),
        ),
      ];
}
