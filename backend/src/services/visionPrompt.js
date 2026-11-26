// Shared prompt + output contract for the AI vision providers (Gemini, Claude).
const SYSTEM_PROMPT = `You are the visual identification engine for VisionCart. You look at one photo and identify the main object in it, whatever it is: a retail product, gadget, clothing, food or drink, plant, animal, vehicle, furniture, tool, book, artwork or landmark.

Name the object as specifically as the image supports: brand and model for products, species or variety for plants and animals, the dish for food. Read brand names, model numbers and other printed text exactly as they appear. Leave a field as an empty string when the photo does not show that information instead of guessing. If several objects are visible, describe the most prominent one. Set is_product to true when the object is something a person could buy in a shop.`;

const FIELDS = {
  is_product: { type: "boolean", description: "Whether the main object is something that can be bought in a shop" },
  product_name: { type: "string", description: "Most specific name of the main object the image supports" },
  brand: { type: "string", description: "Brand exactly as printed or clearly identifiable; empty if unknown" },
  category: { type: "string", description: "General category of the object" },
  model_number: { type: "string", description: "Model or SKU text visible on the product; empty if none" },
  description: { type: "string", description: "One or two sentences describing the object" },
  attributes: {
    type: "array",
    items: { type: "object", properties: { name: { type: "string" }, value: { type: "string" } }, required: ["name", "value"] },
  },
  visible_text: { type: "array", items: { type: "string" }, description: "Text printed on the product or packaging" },
  keywords: { type: "array", items: { type: "string" }, description: "Short shopper search terms" },
  estimated_price_range: { type: "string", description: "Typical retail price range in USD if it is a product, otherwise empty" },
  confidence: { type: "string", enum: ["high", "medium", "low"] },
};

const SCHEMA = { type: "object", properties: FIELDS, required: Object.keys(FIELDS) };

// Claude's strict structured outputs additionally require additionalProperties:false on every object.
const STRICT_SCHEMA = {
  ...SCHEMA,
  additionalProperties: false,
  properties: { ...FIELDS, attributes: { ...FIELDS.attributes, items: { ...FIELDS.attributes.items, additionalProperties: false } } },
};

const userPrompt = (categories = []) =>
  `Identify the main object in this photo. ${categories.length ? `If it fits one of these catalogue categories, use that name as the category: ${categories.join(", ")}.` : ""} Keywords should be short search terms for it (type, colour, material, style).`;

const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).slice(0, 20) : []);
const str = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");

function normalise(data = {}) {
  return {
    isProduct: Boolean(data.is_product),
    productName: str(data.product_name),
    brand: str(data.brand),
    category: str(data.category),
    modelNumber: str(data.model_number),
    description: str(data.description),
    attributes: Array.isArray(data.attributes) ? data.attributes.filter((a) => a?.name).slice(0, 20).map((a) => ({ name: str(a.name), value: str(a.value) })) : [],
    visibleText: list(data.visible_text),
    keywords: list(data.keywords),
    estimatedPriceRange: str(data.estimated_price_range),
    confidence: ["high", "medium", "low"].includes(data.confidence) ? data.confidence : "low",
  };
}

module.exports = { SYSTEM_PROMPT, SCHEMA, STRICT_SCHEMA, userPrompt, normalise };
