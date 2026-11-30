// Re-create public/models/*-v1.glb from the original source GLBs.
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
//   node scripts/optimize-models.mjs <source.glb> <out.glb> [airliner]
//
// What it does (lossless for everything the app renders):
//  - strips every texture (rocket.js / airliner.js re-skin all materials with clean, unbranded ones)
//  - drops animations and UVs (nothing samples a texture any more)
//  - with "airliner": removes landing gear and the original engine internals (the app hides them anyway)
//  - prune + dedup + meshopt reorder, then EXT_meshopt_compression (lossless method: float positions are kept
//    on purpose; the airliner's fuselage shader reads source-space positions)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import fs from "node:fs";

const [inp, out, kind] = process.argv.slice(2);
if (!inp || !out) throw new Error("usage: node scripts/optimize-models.mjs <source.glb> <out.glb> [airliner]");

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(inp);
const root = doc.getRoot();

for (const m of root.listMaterials()) {
  m.setBaseColorTexture(null).setEmissiveTexture(null).setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null);
}
for (const t of root.listTextures()) t.dispose();
for (const a of root.listAnimations()) a.dispose();
for (const mesh of root.listMeshes())
  for (const p of mesh.listPrimitives())
    for (const sem of p.listSemantics()) if (/^TEXCOORD_/.test(sem)) p.setAttribute(sem, null);

const DROP =
  kind === "airliner"
    ? [
        /^Main (wheel|oleo|through|torque|seated|diagonal)/,
        /^Main gear (finite door|door seated)/,
        /^(Finite )?[Nn]ose (wheel|fork|oleo|through|drag|well door|gear)/,
        /^Turbofan -?1 (fan blade|exhaust|rear stator|seated rotating|tapered fan spinner)/,
      ]
    : [];
for (const n of root.listNodes()) if (DROP.some((re) => re.test(n.getName()))) n.dispose();

await doc.transform(prune(), dedup(), reorder({ encoder: MeshoptEncoder, target: "size" }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
for (const e of root.listExtensionsUsed()) if (e.extensionName === "KHR_texture_transform") e.dispose();
await io.write(out, doc);
console.log(`${inp} ${fs.statSync(inp).size} B -> ${out} ${fs.statSync(out).size} B`);
