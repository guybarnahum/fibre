// Role in Fibre: Cloudflare Images adapter for portrait thumbnail rendering.
// Kept service-unaware under infra/providers/cloudflare/ so deployment workers
// pass the service-defined thumbnail dimensions/format without coupling infra
// providers to any Fibre service.
const DEFAULT_SPEC = Object.freeze({
  width: 128,
  height: 128,
  fit: "cover",
  format: "image/jpeg",
  quality: 82,
});

export async function cloudflarePortraitThumbnail(bytes, images, spec = DEFAULT_SPEC) {
  if (typeof images?.input !== "function") throw new Error("Cloudflare Images binding is unavailable");
  const { width, height, fit, format, quality } = { ...DEFAULT_SPEC, ...spec };
  const result = await images.input(new Response(bytes).body)
    .transform({ width, height, fit })
    .output({ format, quality, anim: false });
  const response = result.response();
  if (!response.ok) throw new Error("portrait thumbnail conversion failed");
  return response.arrayBuffer();
}
