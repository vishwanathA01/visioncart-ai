/* eslint-disable no-console */
// Seeds demo accounts, the generated demo catalogue (with visual embeddings)
// and, optionally, real recognition scans of the sample photos.
//   npm run seed            idempotent: only adds what is missing
//   npm run seed -- --reset wipe VisionCart collections + uploads first
//   npm run seed -- --no-scans skip the demo scans
const fs = require("fs/promises");
const path = require("path");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const env = require("../config/env");
const connectDatabase = require("../config/database");
const models = require("../models");
const productService = require("../services/product.service");
const recognition = require("../services/recognition.service");
const storage = require("../services/storage.service");
const ai = require("../services/ai.service");
const { sniff } = require("../middleware/upload");

const { User, Product, Brand, Category, RecognitionJob } = models;
const SEED_DIR = path.resolve(__dirname, "../../seed-data");
const SAMPLES_MANIFEST = path.resolve(__dirname, "../../../frontend/src/data/samples.json");
const SAMPLES_DIR = path.resolve(__dirname, "../../../frontend/public");
const args = new Set(process.argv.slice(2));

// Local demo passwords are public (README). Production gets strong random ones,
// or SEED_ADMIN_PASSWORD / SEED_BUSINESS_PASSWORD / SEED_USER_PASSWORD if provided.
const strong = () => `${require("crypto").randomBytes(12).toString("base64url")}9a`;
const pw = (role, demo) => (env.isProd ? process.env[`SEED_${role.toUpperCase()}_PASSWORD`] || strong() : demo);
const ACCOUNTS = [
  { name: "Ava Admin", email: "admin@visioncart.ai", password: pw("admin", "Admin@12345"), role: "admin", company: "VisionCart" },
  { name: "Ben Business", email: "business@visioncart.ai", password: pw("business", "Business@12345"), role: "business", company: "Northwind Retail" },
  { name: "Dana Demo", email: "demo@visioncart.ai", password: pw("user", "Demo@12345"), role: "user" },
];

async function reset() {
  for (const model of Object.values(models).filter((m) => m?.collection)) await model.deleteMany({});
  for (const dir of ["products", "scans"]) await fs.rm(path.join(env.uploadDir, dir), { recursive: true, force: true });
  console.log("✓ Cleared VisionCart collections and uploads");
}

function waitFor(jobId) {
  return new Promise((resolve) => {
    const stop = recognition.subscribe(jobId, (evt) => {
      if (evt.status === "completed" || evt.status === "failed") { stop(); resolve(evt.status); }
    });
  });
}

async function main() {
  await connectDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  if (args.has("--reset")) await reset();

  const aiHealth = await ai.health();
  if (aiHealth.status !== "healthy") {
    console.warn(`⚠ AI service is ${aiHealth.status} at ${env.ai.url}. Products will be created without visual embeddings.`);
    console.warn("  Start it (see README) and run `npm run seed` again or use Admin → System → Re-index.");
  }

  const users = {};
  const newAccounts = [];
  for (const a of ACCOUNTS) {
    let user = await User.findOne({ email: a.email });
    if (!user) {
      user = await User.create({ ...a, passwordHash: await bcrypt.hash(a.password, 12) });
      newAccounts.push(a);
    }
    users[a.role] = user;
  }
  if (env.isProd && newAccounts.length) {
    // Write freshly generated production credentials to a local, git-ignored file — never to stdout.
    const file = path.resolve(__dirname, "../../../.logs/production-accounts.txt");
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, newAccounts.map((a) => `${a.role.padEnd(9)} ${a.email.padEnd(24)} ${a.password}`).join("\n") + "\n", { mode: 0o600 });
    console.log(`✓ Production account passwords written to ${file}`);
  }
  console.log(`✓ ${ACCOUNTS.length} demo accounts ready`);

  const catalog = JSON.parse(await fs.readFile(path.join(SEED_DIR, "catalog.json"), "utf8"));
  for (const c of catalog.categories) await Category.updateOne({ slug: c.slug }, { $setOnInsert: c }, { upsert: true });
  for (const b of catalog.brands) await Brand.updateOne({ slug: b.slug }, { $setOnInsert: b }, { upsert: true });
  const brandMap = new Map((await Brand.find().lean()).map((b) => [b.name, b]));
  const categoryMap = new Map((await Category.find().lean()).map((c) => [c.name, c]));

  let created = 0;
  let embedded = 0;
  for (const p of catalog.products) {
    let product = await Product.findOne({ slug: p.slug });
    if (!product) {
      const buffer = await fs.readFile(path.join(SEED_DIR, p.image));
      const saved = await storage.saveImage(buffer, { folder: "products", ext: "jpg" });
      const brand = brandMap.get(p.brand);
      const category = categoryMap.get(p.category);
      product = await Product.create({
        ...p, image: undefined,
        brand: brand?._id, brandName: brand?.name, category: category?._id, categoryName: category?.name,
        compareAtPrice: p.compareAtPrice || undefined,
        images: [{ url: saved.url, publicId: saved.publicId, provider: saved.provider, width: 640, height: 640 }],
        createdBy: users.business._id,
      });
      created += 1;
    }
    if (product.embeddingStatus !== "ready" && aiHealth.status === "healthy") {
      const { warnings } = await productService.reindexProduct(product);
      if (!warnings.some((w) => w.type === "embedding_failed")) embedded += 1;
      process.stdout.write(".");
    }
  }
  console.log(`\n✓ Catalogue: ${created} products created, ${embedded} embedded (${await Product.countDocuments()} total)`);

  const demoScans = await RecognitionJob.countDocuments({ owner: users.user._id });
  if (!args.has("--no-scans") && aiHealth.status === "healthy" && demoScans === 0) {
    let samples = [];
    try { samples = JSON.parse(await fs.readFile(SAMPLES_MANIFEST, "utf8")); } catch { /* frontend not present */ }
    const waits = [];
    for (const s of samples) {
      const buffer = await fs.readFile(path.join(SAMPLES_DIR, s.file));
      const file = { buffer, originalname: path.basename(s.file), size: buffer.length, detected: sniff(buffer) };
      const job = await recognition.createJob({ user: users.user, file, options: { useAI: false } });
      waits.push(waitFor(job._id));
    }
    const statuses = await Promise.all(waits);
    console.log(`✓ Ran ${statuses.length} demo scans for ${ACCOUNTS[2].email} (${statuses.filter((s) => s === "completed").length} completed)`);
  }

  if (!env.isProd) {
    console.log("\nDemo accounts:");
    ACCOUNTS.forEach((a) => console.log(`  ${a.role.padEnd(9)} ${a.email.padEnd(24)} ${a.password}`));
  }
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error("Seed failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
